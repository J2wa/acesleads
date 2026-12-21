import { createHash, createHmac, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { z } from 'zod';
import { parsePeerOrigin } from '../service-origins';
import { verifyActor } from './access';
import {
  type Actor,
  dealId,
  enabled,
  Failure,
  fixture,
  getApprovedDealScopeRecord,
  getStaffBinding,
  isProductionMode,
  isRevokedAsync,
  local,
  owner,
  requireThat,
  transaction,
  withDealState,
} from './store';

const text = z.string().trim().min(1).max(500);
const needSchema = z
  .object({
    role: z.string().trim().min(1).max(150),
    language: z.string().trim().min(1).max(150),
    skills: z.array(z.string().trim().min(1).max(150)).min(1).max(30),
    seats: z.int().positive().max(10000),
    hours: z.number().positive().max(100000),
    start: z.string().date(),
    end: z.string().date(),
    timeZone: z.string().trim().min(1).max(150),
    qualificationTest: z.string().trim().min(1).max(150),
  })
  .strict();

const baseScope = {
  approved: z.literal(true),
  name: z.string().trim().min(1).max(150).optional(),
  deliverables: text,
  acceptanceRules: text,
  unit: text,
  volume: z.int().positive(),
  deadline: z.iso.datetime({ offset: true }),
  timeZone: z.string().refine((t) => Intl.supportedValuesOf('timeZone').includes(t)),
  managerId: z.uuid(),
  staffingNeeds: text,
  staffing: z.array(needSchema).min(1).max(50).optional(),
};

const scope = z.object({
  ...baseScope,
  clientReference: z.literal(fixture(310)),
  opportunityId: z.literal(dealId),
});

const productionScope = z.object({
  ...baseScope,
  clientReference: text,
  opportunityId: z.uuid(),
});

type AnyScope = z.infer<typeof productionScope>;

const status = z.object({
  status: text,
  nextMilestone: text.nullable(),
  approvedBlockers: z.array(text),
  refreshedAt: z.iso.datetime(),
});

export function hasLiveWorkzone(): boolean {
  const origin = parsePeerOrigin(process.env.WORKZONE_ORIGIN);
  const key = (process.env.WZ_LEADS_SERVICE_KEY || '').trim();
  return Boolean(origin) && key.length >= 32;
}

export async function callWorkzoneHandoff(payload: object): Promise<Response> {
  const origin = parsePeerOrigin(process.env.WORKZONE_ORIGIN);
  const key = (process.env.WZ_LEADS_SERVICE_KEY || '').trim();
  requireThat(origin && key.length >= 32, 503);
  const body = JSON.stringify({ at: Date.now(), nonce: randomUUID(), payload });
  const sig = createHmac('sha256', key).update(body).digest('hex');
  return fetch(`${origin}/api/internal/v1/workzone-handoff`, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', 'x-wz-leads-sig': sig },
    body,
  });
}

export function simulatorRoot() {
  requireThat(local(), 503);
  const root = process.env.WORKZONE_SIMULATOR_DIR;
  requireThat(enabled().projects && root && isAbsolute(root) && root !== process.env.LEADS_PILOT_DIR, 503);
  return root;
}

async function permission(actor: Actor, opportunityId: string, managerId?: string) {
  requireThat(actor.sessionId && enabled().projects);
  if (local()) {
    requireThat(actor.member === owner);
  } else {
    requireThat(actor.canHandoffProjects === true);
  }
  if (hasLiveWorkzone()) {
    const res = await callWorkzoneHandoff({
      op: 'project.access',
      actorId: actor.member,
      opportunityId,
      ...(managerId ? { managerId } : {}),
    });
    requireThat(res.ok, res.status === 403 ? 403 : 503);
    const policy = z
      .object({ reader: z.literal(actor.member), managerEligible: z.boolean(), allowedProjects: z.array(z.uuid()) })
      .safeParse(await res.json());
    requireThat(policy.success, 503);
    return policy.data;
  }
  requireThat(local(), 503);
  const policy = z
    .object({ reader: z.literal(owner), managerEligible: z.boolean(), allowedProjects: z.array(z.uuid()) })
    .safeParse(JSON.parse(readFileSync(join(simulatorRoot(), 'access.json'), 'utf8')));
  requireThat(policy.success);
  return policy.data;
}

async function approvedScope(actor: Actor, opportunityId: string): Promise<AnyScope> {
  requireThat(actor.sessionId);
  if (local()) {
    requireThat(actor.member === owner);
    const path = join(process.env.LEADS_PILOT_DIR!, 'approved.json');
    requireThat(existsSync(path));
    const parsed = scope.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    requireThat(parsed.success);
    return parsed.data;
  }
  requireThat(isProductionMode() && actor.canHandoffProjects === true);
  const raw = await getApprovedDealScopeRecord(opportunityId);
  requireThat(raw);
  const parsed = productionScope.safeParse(raw);
  requireThat(parsed.success && parsed.data.opportunityId === opportunityId);
  return parsed.data;
}

async function approval(actor: Actor, opportunityId: string) {
  const fields = await approvedScope(actor, opportunityId);
  requireThat((await permission(actor, opportunityId, fields.managerId)).managerEligible);
  return fields;
}

export async function model(actor: Actor, opportunityId: string) {
  const { deliverables, unit, volume } = await approvedScope(actor, opportunityId);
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

export async function preview(actor: Actor, opportunityId: string, another: boolean) {
  const fields = await approval(actor, opportunityId),
    approvalId = fingerprint(fields);
  return withDealState(opportunityId, (s) => {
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

export function toWorkzoneHandoff(id: string, fields: AnyScope) {
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: fields.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const due = new Intl.DateTimeFormat('sv-SE', {
    timeZone: fields.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(fields.deadline));
  const fallbackEnd = due >= today ? due : today;
  return {
    opportunityId: fields.opportunityId,
    handoffId: id,
    confirmed: true as const,
    clientRef: fields.clientReference,
    name: fields.name || fields.deliverables.slice(0, 120),
    deliverables: fields.deliverables,
    acceptanceRules: fields.acceptanceRules,
    unit: fields.unit,
    volume: fields.volume,
    deadline: new Date(fields.deadline).toISOString(),
    timeZone: fields.timeZone,
    managerId: fields.managerId,
    staffing: fields.staffing || [
      {
        role: 'Specialist',
        language: 'English',
        skills: ['annotation'],
        seats: 1,
        hours: 10,
        start: today,
        end: fallbackEnd,
        timeZone: fields.timeZone,
        qualificationTest: 'pilot-qualification',
      },
    ],
  };
}

export async function verifyWorkzoneScope(input: {
  handoffId: string;
  opportunityId: string;
  actorId: string;
  appointment: boolean;
}) {
  if (local()) {
    if (input.opportunityId !== dealId) return null;
    const path = join(process.env.LEADS_PILOT_DIR!, 'approved.json');
    if (!existsSync(path)) return null;
    const parsed = scope.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    if (!parsed.success) return null;
    const fields = parsed.data;
    const h = transaction((s) => {
      const row = s.handoffs[input.handoffId];
      if (!row || s.exited.includes(row.actor)) return null;
      if (!input.appointment && row.actor !== input.actorId) return null;
      return row;
    });
    if (!h || h.approval !== fingerprint(fields)) return null;
    const canonicalHandoff = toWorkzoneHandoff(input.handoffId, fields);
    return {
      creator: owner,
      approved_digest: fingerprint(canonicalHandoff),
      approved_blockers: '[]',
      partnerships: 1,
    };
  }
  if (!isProductionMode()) return null;
  const raw = await getApprovedDealScopeRecord(input.opportunityId);
  if (!raw) return null;
  const parsed = productionScope.safeParse(raw);
  if (!parsed.success || parsed.data.opportunityId !== input.opportunityId) return null;
  const fields = parsed.data;
  const h = await withDealState(input.opportunityId, (s) => {
    const row = s.handoffs[input.handoffId];
    if (!row || s.exited.includes(row.actor)) return null;
    if (!input.appointment && row.actor !== input.actorId) return null;
    return row;
  });
  if (!h || h.approval !== fingerprint(fields)) return null;
  if (await isRevokedAsync(h.actor, undefined, undefined, { failClosed: true })) return null;
  const binding = await getStaffBinding(h.actor);
  if (!binding?.canHandoffProjects) return null;
  const canonicalHandoff = toWorkzoneHandoff(input.handoffId, fields);
  return {
    creator: h.actor,
    approved_digest: fingerprint(canonicalHandoff),
    approved_blockers: '[]',
    partnerships: 1,
  };
}

export async function confirm(actor: Actor, opportunityId: string, id: string) {
  const fields = await approval(actor, opportunityId);
  const h = await withDealState(opportunityId, (s) => {
    const h = s.handoffs[id];
    requireThat(h && h.actor === actor.member && h.approval === fingerprint(fields), 409);
    if (h.phase === 'preview') {
      requireThat(h.created + 300000 > Date.now(), 409);
      h.phase = 'pending';
    }
    return h;
  });

  if (hasLiveWorkzone()) {
    const res = await callWorkzoneHandoff({
      op: 'project.create',
      actorId: actor.member,
      handoff: toWorkzoneHandoff(id, fields),
    });
    if (!res.ok) {
      throw new Failure([403, 404, 409].includes(res.status) ? res.status : 503);
    }
    const created = z
      .object({ projectId: z.uuid(), replay: z.boolean() })
      .safeParse(await res.json());
    requireThat(created.success, 503);
    if (local()) {
      const simDir = process.env.WORKZONE_SIMULATOR_DIR;
      if (simDir && isAbsolute(simDir) && existsSync(join(simDir, 'lose-response'))) {
        throw new Failure(503);
      }
    }
    const projectId = created.data.projectId;
    await verifyActor(actor, opportunityId);
    requireThat((await permission(actor, opportunityId, fields.managerId)).allowedProjects.includes(projectId));
    return withDealState(opportunityId, (s) => {
      s.handoffs[id].phase = 'created';
      s.handoffs[id].projectId = projectId;
      return { handoffId: id, projectId, replay: created.data.replay };
    });
  }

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
  await verifyActor(actor, opportunityId);
  requireThat((await permission(actor, opportunityId, fields.managerId)).allowedProjects.includes(projectId));
  return withDealState(opportunityId, (s) => {
    s.handoffs[id].phase = 'created';
    s.handoffs[id].projectId = projectId;
    return { handoffId: id, projectId };
  });
}

export async function projects(actor: Actor, opportunityId: string) {
  let managerId: string | undefined;
  try {
    managerId = (await approvedScope(actor, opportunityId)).managerId;
  } catch {
    managerId = undefined;
  }
  const allowed = (await permission(actor, opportunityId, managerId)).allowedProjects;
  const list = await withDealState(opportunityId, (s) =>
    Object.values(s.handoffs).filter((h) => h.actor === actor.member),
  );
  return {
    pending: list.find((h) => h.phase === 'pending')?.id,
    approved: await (async () => {
      try {
        await approval(actor, opportunityId);
        return true;
      } catch {
        return false;
      }
    })(),
    another: list.some((h) => h.phase === 'created'),
    projects: list.flatMap((h) => (h.projectId && allowed.includes(h.projectId) ? [h.projectId] : [])),
    liveWorkzone: hasLiveWorkzone(),
  };
}

export async function refresh(actor: Actor, opportunityId: string, projectId: string) {
  requireThat((await permission(actor, opportunityId)).allowedProjects.includes(projectId), 404);
  const h = await withDealState(opportunityId, (s) =>
    Object.values(s.handoffs).find((h) => h.projectId === projectId && h.actor === actor.member),
  );
  requireThat(h, 404);
  let next;
  try {
    if (hasLiveWorkzone()) {
      const res = await callWorkzoneHandoff({
        op: 'project.status',
        actorId: actor.member,
        projectId,
        opportunityId,
      });
      if (!res.ok) throw new Error('status unavailable');
      next = status.parse(await res.json());
    } else {
      next = status.parse(JSON.parse(readFileSync(join(simulatorRoot(), projectId + '.status.json'), 'utf8')));
    }
  } catch {
    requireThat(h.last, 503);
    return { ...h.last, stale: true };
  }
  const current = next;
  return withDealState(opportunityId, (s) => {
    const row = s.handoffs[h.id];
    if (row.last && Date.parse(row.last.refreshedAt) > Date.parse(current.refreshedAt))
      return { ...row.last, stale: true };
    row.last = current;
    return { ...current, stale: false };
  });
}
