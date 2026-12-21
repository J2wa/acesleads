import { z } from 'zod';
import { incoming, mail, seq, uuid } from './mail';
import { check } from './delivery';
import {
  type Actor,
  enabled,
  Failure,
  findActiveDealIdsForThread,
  isRevokedAsync,
  local,
  mailboxId as fixtureMailboxId,
  owner,
  requireThat,
  threadId as fixtureThreadId,
  withDealState,
} from './store';

const envelope = {
  v: z.literal(1),
  id: uuid,
  source: z.literal('aces-mail'),
  sequence: z.int().positive(),
  occurredAt: z.iso.datetime(),
};
const record = { mailboxId: uuid, threadId: uuid };
const event = z.discriminatedUnion('type', [
  z.strictObject({
    ...envelope,
    type: z.literal('thread.reply'),
    recordIds: z.strictObject({ ...record, messageId: uuid, parentMessageId: uuid }),
  }),
  z.strictObject({
    ...envelope,
    type: z.literal('delivery.status'),
    recordIds: z.strictObject({ ...record, deliveryId: uuid, sendRequestId: uuid }),
  }),
]);

export async function threadState(
  actor: Actor | null,
  opportunityId: string,
  version: number,
  afterSequence: number,
) {
  const snapshot = z
    .object({ threadId: uuid, sequence: seq, confirmedReplyIds: z.array(uuid) })
    .parse(await mail(actor, opportunityId, 'threads/state', version, { afterSequence }));
  requireThat(snapshot.sequence >= afterSequence, 503);
  return snapshot;
}

const ignored = { result: 'ignored' };

async function consumeForDeal(opportunityId: string, input: z.infer<typeof event>) {
  const { id, sequence } = input;
  const link = await withDealState(opportunityId, (s) => {
    const blocked = local()
      ? s.exited.includes(owner)
      : Boolean(s.link.linkActor && s.exited.includes(s.link.linkActor.member));
    if (s.link.initializing || !s.link.active || s.events['mail:' + id] || blocked) return;
    if (input.type === 'thread.reply') {
      if (sequence <= s.link.sequence) return;
    } else {
      const r = input.recordIds,
        d = s.deliveries[r.sendRequestId];
      if (
        !enabled().send ||
        !d ||
        d.linkId !== s.link.id ||
        sequence <= d.sequence ||
        (d.deliveryId && d.deliveryId !== r.deliveryId)
      )
        return;
    }
    return s.link;
  });
  if (!link) return ignored;
  if (!local() && link.linkActor) {
    if (await isRevokedAsync(link.linkActor.member, undefined, undefined, { failClosed: true })) {
      return ignored;
    }
  }
  try {
    if (input.type === 'delivery.status') {
      const r = input.recordIds;
      await check(null, opportunityId, link.version, r.sendRequestId, false, {
        deliveryId: r.deliveryId,
        sequence,
      });
    } else {
      const { messageId, parentMessageId } = input.recordIds;
      const gap = sequence > link.sequence + 1;
      if (!gap && !link.parents.includes(parentMessageId)) return ignored;
      const snapshot = gap
        ? await threadState(null, opportunityId, link.version, link.sequence)
        : { sequence, confirmedReplyIds: [messageId] };
      requireThat(snapshot.sequence >= sequence, 503);
      return await withDealState(opportunityId, (s) => {
        if (
          s.link.id !== link.id ||
          !s.link.active ||
          s.events['mail:' + id] ||
          snapshot.sequence <= s.link.sequence
        )
          return ignored;
        for (const reply of snapshot.confirmedReplyIds) {
          if (s.link.parents.includes(reply)) continue;
          s.link.parents.push(reply);
          s.replies[reply] ??= link.id;
        }
        s.link.sequence = snapshot.sequence;
        s.events['mail:' + id] = true;
        for (const [key, aggregate] of Object.entries(s.pending))
          if (aggregate === link.id) delete s.pending[key];
        return { result: 'applied', sequence: snapshot.sequence };
      });
    }
    return await withDealState(opportunityId, (s) => {
      if (!s.link.active || s.link.id !== link.id || s.events['mail:' + id]) return ignored;
      s.events['mail:' + id] = true;
      delete s.pending[id];
      return { result: 'applied', sequence };
    });
  } catch {
    await withDealState(opportunityId, (s) => {
      if (s.link.active && s.link.id === link.id) {
        if (input.type === 'delivery.status') {
          const q = input.recordIds.sendRequestId;
          s.pending[id] = q;
          if (s.deliveries[q]) s.deliveries[q].stale = true;
        } else s.pending[id] = link.id;
      }
    });
    throw new Failure(503);
  }
}

export async function consume(req: Request) {
  const input = event.parse(await incoming(req, 'events'));
  if (local()) {
    requireThat(
      input.recordIds.mailboxId === fixtureMailboxId && input.recordIds.threadId === fixtureThreadId,
    );
  }
  const deals = await findActiveDealIdsForThread(input.recordIds.mailboxId, input.recordIds.threadId);
  if (!deals.length) return ignored;
  let applied: { result: string; sequence?: number } | null = null;
  for (const opportunityId of deals) {
    const res = await consumeForDeal(opportunityId, input);
    if (res.result === 'applied') applied = res;
  }
  return applied || ignored;
}
