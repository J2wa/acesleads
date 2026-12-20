import { z } from 'zod';
import { incoming, mail, seq, uuid } from './mail';
import { check } from './delivery';
import { type Actor, enabled, Failure, mailboxId, owner, requireThat, threadId, transaction } from './store';

const envelope = {
  v: z.literal(1),
  id: uuid,
  source: z.literal('aces-mail'),
  sequence: z.int().positive(),
  occurredAt: z.iso.datetime(),
};
const record = { mailboxId: z.literal(mailboxId), threadId: z.literal(threadId) };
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

export async function threadState(actor: Actor | null, version: number, afterSequence: number) {
  const snapshot = z
    .object({ threadId: z.literal(threadId), sequence: seq, confirmedReplyIds: z.array(uuid) })
    .parse(await mail(actor, 'threads/state', version, { afterSequence }));
  requireThat(snapshot.sequence >= afterSequence, 503);
  return snapshot;
}

const ignored = { result: 'ignored' };
export async function consume(req: Request) {
  const input = event.parse(await incoming(req, 'events'));
  const { id, sequence } = input;
  const link = transaction((s) => {
    if (s.link.initializing || !s.link.active || s.events['mail:' + id] || s.exited.includes(owner)) return;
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
  try {
    if (input.type === 'delivery.status') {
      const r = input.recordIds;
      await check(null, link.version, r.sendRequestId, false, { deliveryId: r.deliveryId, sequence });
    } else {
      const { messageId, parentMessageId } = input.recordIds;
      const gap = sequence > link.sequence + 1;
      if (!gap && !link.parents.includes(parentMessageId)) return ignored;
      const snapshot = gap
        ? await threadState(null, link.version, link.sequence)
        : { sequence, confirmedReplyIds: [messageId] };
      requireThat(snapshot.sequence >= sequence, 503);
      return transaction((s) => {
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
    return transaction((s) => {
      if (!s.link.active || s.link.id !== link.id || s.events['mail:' + id]) return ignored;
      s.events['mail:' + id] = true;
      delete s.pending[id];
      return { result: 'applied', sequence };
    });
  } catch {
    transaction((s) => {
      if (s.link.active && s.link.id === link.id) {
        if (input.type === 'delivery.status') {
          const q = input.recordIds.sendRequestId;
          s.pending[id] = q;
          s.deliveries[q].stale = true;
        } else s.pending[id] = link.id;
      }
    });
    throw new Failure(503);
  }
}
