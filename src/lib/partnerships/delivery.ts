import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { mail, seq, uuid, Refused } from './mail';
import { type Actor, type Delivery, Failure, requireThat, withDealState } from './store';

export const states = z.enum(['provider_accepted', 'delivered', 'bounced', 'uncertain_pending_reconcile']);
const evidence = z.object({
  sendRequestId: uuid,
  deliveryId: uuid,
  state: states,
  sequence: seq,
});
const reconciliation = evidence.omit({ sendRequestId: true }).extend({
  retryAllowed: z.boolean(),
  state: z.string(),
});
const unknown = 'uncertain_pending_reconcile';
const summary = (d: Delivery) => ({ sendRequestId: d.sendRequestId, state: d.state, stale: !!d.stale });

async function update(
  opportunityId: string,
  q: string,
  version: number,
  result: z.infer<typeof evidence> | z.infer<typeof reconciliation>,
) {
  return withDealState(opportunityId, (s) => {
    const d = s.deliveries[q];
    requireThat(
      s.link.active &&
        s.link.version === version &&
        s.link.id === d.linkId &&
        (!d.deliveryId || d.deliveryId === result.deliveryId) &&
        (!('sendRequestId' in result) || result.sendRequestId === q),
      409,
    );
    if (!d.deliveryId || result.sequence > d.sequence) {
      const rejected =
        'retryAllowed' in result && result.retryAllowed === true && result.state === 'not_accepted';
      const next = rejected ? 'not_accepted' : states.parse(result.state);
      requireThat(!rejected || d.state === unknown, 409);
      if (
        d.state === unknown ||
        (d.state === 'provider_accepted' && next !== unknown) ||
        next === d.state ||
        (d.state === 'delivered' && next === 'bounced')
      ) {
        d.deliveryId = result.deliveryId;
        d.sequence = result.sequence;
        d.state = next;
        d.stale = false;
        if (rejected) s.reviews = {};
      }
    }
    return summary(d);
  });
}

export async function send(
  actor: Actor,
  opportunityId: string,
  version: number,
  input: {
    draftId: string;
    version: number;
    reviewId: string;
    attachmentIds: string[];
    confirmed: true;
  },
) {
  // Reserve before dispatch. A crash or lost acknowledgement stays unknown.
  const reserved = await withDealState(opportunityId, (s) => {
    const same = Object.values(s.deliveries).find((d) => d.reviewId === input.reviewId);
    const r = same || s.reviews[input.reviewId];
    requireThat(
      r &&
        s.link.active &&
        s.link.version === version &&
        r.linkId === s.link.id &&
        r.actor === actor.member &&
        r.draftId === input.draftId &&
        r.version === input.version &&
        JSON.stringify(input.attachmentIds) === JSON.stringify(r.attachmentIds),
      409,
    );
    if (same) return { existing: true, d: same };
    requireThat(
      s.reviews[input.reviewId].expires > Date.now() &&
        !Object.values(s.deliveries).some(
          (d) => d.state === unknown || (d.draftId === input.draftId && d.state !== 'not_accepted'),
        ),
      409,
    );
    const d: Delivery = {
      actor: actor.member,
      linkId: s.link.id,
      draftId: r.draftId,
      version: r.version,
      reviewId: input.reviewId,
      attachmentIds: r.attachmentIds,
      sendRequestId: randomUUID(),
      sequence: 0,
      state: unknown,
    };
    s.deliveries[d.sendRequestId] = d;
    delete s.reviews[input.reviewId];
    return { existing: false, d };
  });
  const q = reserved.d.sendRequestId;
  if (reserved.existing) {
    // Lookup can race the first dispatch. Never submit again while the provider has no ID.
    if (!reserved.d.deliveryId) return summary(reserved.d);
    return check(actor, opportunityId, version, q, false);
  }
  let raw;
  try {
    raw = await mail(actor, opportunityId, 'send', version, { ...input, sendRequestId: q });
  } catch (error) {
    // P1 explicitly guarantees zero submissions for action_denied/review_required.
    // Other transport and response failures cannot prove non-acceptance.
    if (error instanceof Refused)
      await withDealState(opportunityId, (s) => {
        const d = s.deliveries[q];
        if (d.state === unknown && !d.deliveryId) {
          d.state = 'not_accepted';
          s.reviews = {};
        }
      });
    if (error instanceof Failure && error.status !== 503) throw error;
    return summary(reserved.d);
  }
  const parsed = evidence.safeParse(raw);
  if (!parsed.success) return summary(reserved.d);
  return update(opportunityId, q, version, parsed.data);
}

export async function check(
  actor: Actor | null,
  opportunityId: string,
  version: number,
  q: string,
  reconcile: boolean,
  event?: { deliveryId: string; sequence: number },
) {
  const original = await withDealState(opportunityId, (s) =>
    s.deliveries[q]?.linkId === s.link.id ? s.deliveries[q] : undefined,
  );
  requireThat(original && (!actor || original.actor === actor.member), 404);
  const result = evidence.parse(await mail(actor, opportunityId, 'delivery/lookup', version, { sendRequestId: q }));
  if (event) requireThat(result.deliveryId === event.deliveryId && result.sequence >= event.sequence, 503);
  const current = await update(opportunityId, q, version, result);
  if (reconcile && current.state === unknown && actor) {
    const next = reconciliation.parse(
      await mail(actor, opportunityId, 'delivery/reconcile', version, {
        deliveryId: result.deliveryId,
        operationId: randomUUID(),
      }),
    );
    return update(opportunityId, q, version, next);
  }
  return current;
}
