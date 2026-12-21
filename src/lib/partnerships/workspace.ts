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
  defaultMailboxId,
  enabled,
  Failure,
  fixture,
  local,
  mailboxId,
  owner,
  requireThat,
  threadId,
  withDealState,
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

async function changeLink(actor: Actor, opportunityId: string, input: LinkCommand) {
  const { operationId, expectedVersion } = input;
  const candidateId = input.action === 'link' ? input.candidateId : undefined;
  const prior = await withDealState(opportunityId, (s) => s.operations[operationId]);
  if (prior) {
    requireThat(prior.expectedVersion === expectedVersion && prior.candidateId === candidateId, 409);
    return { linkVersion: prior.linkVersion, active: prior.active, linkId: prior.linkId };
  }
  let validatedMailboxId: string | undefined;
  let validatedThreadId: string | undefined;
  if (candidateId) {
    const result = await mail(actor, opportunityId, 'links/validate', expectedVersion, {
      candidateId,
      operationId,
    });
    const parsed = z
      .object({ eligible: z.literal(true), threadId: uuid, mailboxId: uuid })
      .safeParse(result);
    requireThat(parsed.success, 409);
    if (local()) {
      requireThat(parsed.data.threadId === threadId && parsed.data.mailboxId === mailboxId, 409);
    }
    validatedMailboxId = parsed.data.mailboxId;
    validatedThreadId = parsed.data.threadId;
  }
  const link = await withDealState(opportunityId, (s) => {
    requireThat(s.link.version === expectedVersion && s.link.active !== !!candidateId, 409);
    s.reviews = {};
    s.intents = {};
    s.link = {
      ...s.link,
      active: !!candidateId,
      version: expectedVersion + 1,
      id: candidateId ? randomUUID() : s.link.id,
      initializing: !!candidateId,
      ...(candidateId
        ? {
            mailboxId: validatedMailboxId,
            threadId: validatedThreadId,
            linkActor: { member: actor.member, mail: actor.mail },
          }
        : {}),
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
      const baseline = await threadState(actor, opportunityId, link.version, 0);
      await withDealState(opportunityId, (s) => {
        requireThat(
          s.link.id === link.id && s.link.version === link.version && baseline.sequence >= link.sequence,
          409,
        );
        s.link.sequence = baseline.sequence;
        s.link.parents = local()
          ? [fixture(601), ...baseline.confirmedReplyIds]
          : [...baseline.confirmedReplyIds];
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
      await withDealState(opportunityId, (s) => {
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
  requireThat(local() ? id === dealId : uuid.safeParse(id).success, 404);
  const input = command.parse(raw);
  const project = ['projects', 'preview', 'confirm', 'refresh'].includes(input.action);
  const actor = await currentGrant(project, id);
  if (local()) {
    requireThat(
      actor.sessionId && actor.member === owner && (project ? enabled().projects : enabled().read),
      404,
    );
  } else {
    requireThat(
      actor.sessionId &&
        (project ? enabled().projects && actor.canHandoffProjects === true : enabled().read),
      404,
    );
  }
  switch (input.action) {
    case 'projects':
      return projects(actor, id);
    case 'preview':
      return preview(actor, id, input.another);
    case 'confirm':
      return confirm(actor, id, input.handoffId);
    case 'refresh':
      return refresh(actor, id, input.projectId);
    case 'link':
    case 'unlink':
      return changeLink(actor, id, input);
  }
  const link = await withDealState(id, (s) => s.link);
  requireThat(!link.initializing, 503);
  if (input.action === 'manage') return { active: link.active, version: link.version };
  if (input.action === 'picker') {
    const { items } = z.object({ items: z.array(item) }).parse(
      await mail(actor, id, 'picker', link.version, {
        query: input.query,
        cursor: null,
        limit: 20,
      }),
    );
    if (local()) {
      return { items: items.filter((i) => i.mailboxId === mailboxId && i.threadId === threadId) };
    }
    const expectedMailboxId = link.mailboxId || defaultMailboxId();
    return {
      items: expectedMailboxId ? items.filter((i) => i.mailboxId === expectedMailboxId) : items,
    };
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
    return withDealState(id, (s) => {
      requireThat(s.link.active && s.link.id === link.id, 409);
      const canSend = enabled().send && (local() || actor.canSend === true);
      const deliveries = (canSend ? Object.values(s.deliveries) : [])
        .filter((d) => d.actor === actor.member && d.linkId === link.id)
        .map((d) => ({ sendRequestId: d.sendRequestId, state: d.state, stale: !!d.stale }));
      const parentMessageIds = [...s.link.parents];
      return {
        active: true,
        version: link.version,
        send: canSend,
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
  requireThat(enabled().send && (local() || actor.canSend === true) && link.active);
  const { action, ...fields } = input;
  switch (action) {
    case 'check':
      return check(actor, id, link.version, input.sendRequestId, true);
    case 'send':
      requireThat((await readDealMail(id, null)).ok, 404);
      return send(actor, id, link.version, {
        reviewId: input.reviewId,
        draftId: input.draftId,
        version: input.version,
        attachmentIds: input.attachmentIds,
        confirmed: true,
      });
    case 'suggest':
    case 'milestone': {
      requireThat((await readDealMail(id, null)).ok);
      if (input.action === 'suggest') return model(actor, id);
      if (input.action !== 'milestone') throw new Failure();
      const current = await refresh(actor, id, input.projectId);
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
      const saved = z.object(draft).parse(await mail(actor, id, 'drafts/save', link.version, fields));
      requireThat(!input.draftId || input.draftId === saved.draftId, 409);
      await withDealState(id, (s) => {
        for (const [key, r] of Object.entries(s.reviews))
          if (r.draftId === saved.draftId && r.version < saved.version) delete s.reviews[key];
      });
      return saved;
    }
    case 'review': {
      const result = review.parse(
        await mail(actor, id, 'drafts/review', link.version, { ...fields, operationId: randomUUID() }),
      );
      requireThat(result.version === input.version, 409);
      await withDealState(id, (s) => {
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
