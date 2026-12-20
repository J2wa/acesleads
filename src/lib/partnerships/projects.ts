// Private local simulator only. No Workzone network protocol is assumed here.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { z } from 'zod';
import { verifyActor } from './access';
import { type Actor, dealId, enabled, Failure, fixture, owner, requireThat, transaction } from './store';

const text = z.string().trim().min(1).max(500);
const scope = z.object({
  approved: z.literal(true),
  clientReference: z.literal(fixture(310)),
  opportunityId: z.literal(dealId),
  deliverables: text,
  acceptanceRules: text,
  unit: text,
  volume: z.int().positive(),
  deadline: z.iso.datetime({ offset: true }),
  timeZone: z.string().refine((t) => Intl.supportedValuesOf('timeZone').includes(t)),
  managerId: z.literal(fixture(103)),
  staffingNeeds: text,
});
const status = z.object({
  status: text,
  nextMilestone: text,
  approvedBlockers: z.array(text),
  refreshedAt: z.iso.datetime(),
});
export function simulatorRoot() {
  const root = process.env.WORKZONE_SIMULATOR_DIR;
  requireThat(enabled().projects && root && isAbsolute(root) && root !== process.env.LEADS_PILOT_DIR, 503);
  return root;
}
function permission(actor: Actor) {
  requireThat(actor.member === owner && actor.sessionId && enabled().projects);
  const policy = z
    .object({ reader: z.literal(owner), managerEligible: z.boolean(), allowedProjects: z.array(z.uuid()) })
    .safeParse(JSON.parse(readFileSync(join(simulatorRoot(), 'access.json'), 'utf8')));
  requireThat(policy.success);
  return policy.data;
}
function approvedScope(actor: Actor) {
  requireThat(actor.member === owner && actor.sessionId);
  const path = join(process.env.LEADS_PILOT_DIR!, 'approved.json');
  requireThat(existsSync(path));
  const parsed = scope.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  requireThat(parsed.success);
  return parsed.data;
}

function approval(actor: Actor) {
  requireThat(permission(actor).managerEligible);
  return approvedScope(actor);
}

export function model(actor: Actor) {
  const { deliverables, unit, volume } = approvedScope(actor);
  return {
    subject: 'Pilot scope',
    text:
      'Thank you for confirming the scope. We will prepare ' +
      deliverables +
      ' (' +
      volume +
      ' ' +
      unit +
      '). Please let us know if the requirements change.',
  };
}

const fingerprint = (fields: object) => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
export function preview(actor: Actor, another: boolean) {
  const fields = approval(actor),
    approvalId = fingerprint(fields);
  return transaction((s) => {
    const list = Object.values(s.handoffs);
    requireThat(
      !list.some((x) => x.phase === 'pending') && another === list.some((x) => x.phase === 'created'),
      409,
    );
    for (const h of list) if (h.phase === 'preview') delete s.handoffs[h.id];
    const id = randomUUID();
    s.handoffs[id] = { actor: actor.member, id, approval: approvalId, created: Date.now(), phase: 'preview' };
    return { handoffId: id, fields };
  });
}

export async function confirm(actor: Actor, id: string) {
  const fields = approval(actor);
  const h = transaction((s) => {
    const h = s.handoffs[id];
    requireThat(h && h.actor === actor.member && h.approval === fingerprint(fields), 409);
    if (h.phase === 'preview') {
      requireThat(h.created + 300000 > Date.now(), 409);
      h.phase = 'pending';
    }
    return h;
  });
  const root = simulatorRoot();
  const path = join(root, id + '.json');
  if (!existsSync(path)) {
    // In the simulator this file stands in for the owner-side unique key.
    const count = transaction((s) => Object.values(s.handoffs).filter((x) => x.phase === 'created').length);
    requireThat(!h.projectId, 503);
    const projectId = count === 0 ? fixture(901) : count === 1 ? fixture(902) : randomUUID();
    writeFileSync(
      path,
      JSON.stringify({ handoffId: id, projectId, fields, confirmed: true, actorId: actor.member }),
      { mode: 0o600, flag: 'wx', flush: true },
    );
    if (existsSync(join(root, 'lose-response'))) throw new Failure(503);
  }
  const existing = JSON.parse(readFileSync(path, 'utf8'));
  requireThat(
    existing.handoffId === id &&
      fingerprint(existing.fields) === h.approval &&
      existing.actorId === actor.member &&
      (!h.projectId || existing.projectId === h.projectId),
    409,
  );
  const projectId = z.uuid().parse(existing.projectId);
  await verifyActor(actor);
  requireThat(permission(actor).allowedProjects.includes(projectId));
  return transaction((s) => {
    s.handoffs[id].phase = 'created';
    s.handoffs[id].projectId = projectId;
    return { handoffId: id, projectId };
  });
}

export function projects(actor: Actor) {
  const allowed = permission(actor).allowedProjects;
  const list = transaction((s) => Object.values(s.handoffs).filter((h) => h.actor === actor.member));
  return {
    pending: list.find((h) => h.phase === 'pending')?.id,
    approved: (() => {
      try {
        approval(actor);
        return true;
      } catch {
        return false;
      }
    })(),
    another: list.some((h) => h.phase === 'created'),
    projects: list.flatMap((h) => (h.projectId && allowed.includes(h.projectId) ? [h.projectId] : [])),
  };
}

export function refresh(actor: Actor, projectId: string) {
  requireThat(permission(actor).allowedProjects.includes(projectId), 404);
  const h = transaction((s) =>
    Object.values(s.handoffs).find((h) => h.projectId === projectId && h.actor === actor.member),
  );
  requireThat(h, 404);
  let next;
  try {
    next = status.parse(JSON.parse(readFileSync(join(simulatorRoot(), projectId + '.status.json'), 'utf8')));
  } catch {
    requireThat(h.last, 503);
    return { ...h.last, stale: true };
  }
  const current = next;
  return transaction((s) => {
    const row = s.handoffs[h.id];
    if (row.last && Date.parse(row.last.refreshedAt) > Date.parse(current.refreshedAt))
      return { ...row.last, stale: true };
    row.last = current;
    return { ...current, stale: false };
  });
}
