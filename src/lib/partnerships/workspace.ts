import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { readDealMail } from '../deal-mail';
import { currentGrant } from './access';
import { check, send } from './delivery';
import { threadState } from './events';
import { mail, seq, uuid } from './mail';
import { confirm, model, preview, projects, refresh } from './projects';
import {
  type Actor,
  dealId,
  enabled,
  Failure,
  fixture,
  mailboxId,
  owner,
  requireThat,
  threadId,
  transaction,
} from './store';

const positive = z.int().positive();
const addresses = z.array(z.email()).max(30);
const envelope = {
  to: addresses.min(1),
  cc: addresses,
  bcc: addresses,
  subject: z
    .string()
    .min(1)
    .max(500)
    .refine((v) => !!v.trim() && !/[\r\n]/.test(v)),
  text: z.string().min(1).max(50000),
};
const draft = { draftId: uuid, version: positive };
const confirmed = { confirmed: z.literal(true) };
const operation = { operationId: uuid, expectedVersion: seq, ...confirmed };
const command = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('open') }),
  z.strictObject({ action: z.literal('manage') }),
  z.strictObject({ action: z.literal('picker'), query: z.string().max(200) }),
  z.strictObject({ action: z.literal('link'), candidateId: uuid, ...operation }),
  z.strictObject({ action: z.literal('unlink'), ...operation }),
  z.strictObject({ action: z.literal('suggest') }),
  z.strictObject({ action: z.literal('milestone'), projectId: uuid }),
  z.strictObject({
    action: z.literal('save'),
    draftId: uuid.nullable(),
    expectedVersion: seq,
    operationId: uuid,
    ...envelope,
    replyMessageId: uuid.nullable(),
    attachmentIds: z.array(uuid),
  }),
  z.strictObject({ action: z.literal('review'), ...draft }),
  z.strictObject({
    action: z.literal('send'),
    ...draft,
    reviewId: uuid,
    attachmentIds: z.array(uuid),
    ...confirmed,
  }),
  z.strictObject({ action: z.literal('check'), sendRequestId: uuid }),
  z.strictObject({ action: z.literal('projects') }),
  z.strictObject({ action: z.literal('preview'), another: z.boolean() }),
  z.strictObject({ action: z.literal('confirm'), handoffId: uuid, ...confirmed }),
  z.strictObject({ action: z.literal('refresh'), projectId: uuid }),
]);
type LinkCommand = Extract<z.infer<typeof command>, { action: 'link' | 'unlink' }>;
const item = z.object({ threadId: uuid, mailboxId: uuid, subject: z.string(), candidateId: uuid });
const review = z.object({
  reviewId: uuid,
  version: positive,
  from: z.email(),
  replyTo: z.email(),
  ...envelope,
  attachments: z.array(z.object({ id: uuid, name: z.string() })),
});

async function changeLink(actor: Actor, input: LinkCommand) {
  const { operationId, expectedVersion } = input;
  const candidateId = input.action === 'link' ? input.candidateId : undefined;
  const prior = transaction((s) => s.operations[operationId]);
  if (prior) {
    requireThat(prior.expectedVersion === expectedVersion && prior.candidateId === candidateId, 409);
    return { linkVersion: prior.linkVersion, active: prior.active, linkId: prior.linkId };
  }
  if (candidateId) {
    const result = await mail(actor, 'links/validate', expectedVersion, { candidateId, operationId });
    requireThat(
      z
        .object({ eligible: z.literal(true), threadId: z.literal(threadId), mailboxId: z.literal(mailboxId) })
        .safeParse(result).success,
      409,
    );
  }
  const link = transaction((s) => {
    requireThat(s.link.version === expectedVersion && s.link.active !== !!candidateId, 409);
    s.reviews = {};
    s.intents = {};
    s.link = {
      ...s.link,
      active: !!candidateId,
      version: expectedVersion + 1,
      id: candidateId ? randomUUID() : s.link.id,
      initializing: !!candidateId,
    };
    if (!candidateId)
      s.operations[operationId] = {
        expectedVersion,
        linkId: s.link.id,
        linkVersion: s.link.version,
        active: false,
      };
    return s.link;
  });
  if (candidateId) {
    try {
      const baseline = await threadState(actor, link.version, 0);
      transaction((s) => {
        requireThat(
          s.link.id === link.id && s.link.version === link.version && baseline.sequence >= link.sequence,
          409,
        );
        s.link.sequence = baseline.sequence;
        s.link.parents = [fixture(601), ...baseline.confirmedReplyIds];
        s.link.initializing = false;
        s.operations[operationId] = {
          candidateId,
          expectedVersion,
          linkId: link.id,
          linkVersion: link.version,
          active: true,
        };
      });
    } catch (error) {
      transaction((s) => {
        if (s.link.id === link.id && s.link.initializing) {
          s.link.active = false;
          s.link.initializing = false;
          s.link.version++;
        }
      });
      throw error;
    }
  }
  return { linkVersion: link.version, active: link.active, linkId: link.id };
}

export async function workspace(id: string, raw: unknown) {
  requireThat(id === dealId, 404);
  const input = command.parse(raw);
  const project = ['projects', 'preview', 'confirm', 'refresh'].includes(input.action);
  const actor = await currentGrant(project);
  requireThat(
    actor.sessionId && actor.member === owner && (project ? enabled().projects : enabled().read),
    404,
  );
  switch (input.action) {
    case 'projects':
      return projects(actor);
    case 'preview':
      return preview(actor, input.another);
    case 'confirm':
      return confirm(actor, input.handoffId);
    case 'refresh':
      return refresh(actor, input.projectId);
    case 'link':
    case 'unlink':
      return changeLink(actor, input);
  }
  const link = transaction((s) => s.link);
  requireThat(!link.initializing, 503);
  if (input.action === 'manage') return { active: link.active, version: link.version };
  if (input.action === 'picker') {
    const { items } = z.object({ items: z.array(item) }).parse(
      await mail(actor, 'picker', link.version, {
        query: input.query,
        cursor: null,
        limit: 20,
      }),
    );
    return { items: items.filter((i) => i.mailboxId === mailboxId && i.threadId === threadId) };
  }
  if (input.action === 'open') {
    if (!link.active) {
      return {
        active: false,
        version: link.version,
        liveMail: Boolean(process.env.PARTNERSHIPS_MAIL_ORIGIN),
      };
    }
    const response = await readDealMail(id, null);
    requireThat(response.ok, response.status);
    let openInMail: string | null = null;
    try {
      const payload = (await response.json()) as { openInMail?: unknown };
      if (typeof payload?.openInMail === 'string') openInMail = payload.openInMail;
    } catch {
      openInMail = null;
    }
    return transaction((s) => {
      requireThat(s.link.active && s.link.id === link.id, 409);
      const deliveries = (enabled().send ? Object.values(s.deliveries) : [])
        .filter((d) => d.actor === actor.member && d.linkId === link.id)
        .map((d) => ({ sendRequestId: d.sendRequestId, state: d.state, stale: !!d.stale }));
      const parentMessageIds = [...s.link.parents];
      return {
        active: true,
        version: link.version,
        send: enabled().send,
        deliveries,
        replies: Object.keys(s.replies).filter((mid) => s.replies[mid] === link.id),
        parentMessageIds,
        latestMessageId: parentMessageIds[parentMessageIds.length - 1] ?? null,
        liveMail: Boolean(process.env.PARTNERSHIPS_MAIL_ORIGIN),
        openInMail,
        stale: Object.values(s.pending).includes(link.id),
      };
    });
  }
  requireThat(enabled().send && link.active);
  const { action, ...fields } = input;
  switch (action) {
    case 'check':
      return check(actor, link.version, input.sendRequestId, true);
    case 'send':
      requireThat((await readDealMail(id, null)).ok, 404);
      return send(actor, link.version, {
        reviewId: input.reviewId,
        draftId: input.draftId,
        version: input.version,
        attachmentIds: input.attachmentIds,
        confirmed: true,
      });
    case 'suggest':
    case 'milestone': {
      requireThat((await readDealMail(id, null)).ok);
      if (input.action === 'suggest') return model(actor);
      if (input.action !== 'milestone') throw new Failure();
      const current = await refresh(actor, input.projectId);
      requireThat(!current.stale, 503);
      return {
        subject: 'Project update',
        text:
          current.status +
          '\nNext milestone: ' +
          (current.nextMilestone ?? 'none') +
          (current.approvedBlockers.length ? '\nBlockers: ' + current.approvedBlockers.join(', ') : ''),
      };
    }
    case 'save': {
      requireThat(!input.replyMessageId || link.parents.includes(input.replyMessageId), 409);
      const saved = z.object(draft).parse(await mail(actor, 'drafts/save', link.version, fields));
      requireThat(!input.draftId || input.draftId === saved.draftId, 409);
      transaction((s) => {
        for (const [key, r] of Object.entries(s.reviews))
          if (r.draftId === saved.draftId && r.version < saved.version) delete s.reviews[key];
      });
      return saved;
    }
    case 'review': {
      const result = review.parse(
        await mail(actor, 'drafts/review', link.version, { ...fields, operationId: randomUUID() }),
      );
      requireThat(result.version === input.version, 409);
      transaction((s) => {
        requireThat(s.link.id === link.id && s.link.active, 409);
        s.reviews[result.reviewId] = {
          actor: actor.member,
          linkId: link.id,
          version: result.version,
          draftId: input.draftId,
          attachmentIds: result.attachments.map((f) => f.id),
          expires: Date.now() + 300000,
        };
      });
      return result;
    }
  }
}
