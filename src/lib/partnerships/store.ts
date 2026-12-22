import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { isHostedProduction } from '../service-origins';
import { getSupabaseAdmin } from '../supabase';

export const fixture = (n: number) => '00000000-0000-4000-8000-000000000' + n;
export const dealId = fixture(301),
  threadId = fixture(501),
  mailboxId = fixture(401);
export const owner = fixture(101);
export const loopback = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class Failure extends Error {
  constructor(public status = 403) {
    super('Action unavailable');
  }
}
export function requireThat(test: unknown, status = 403): asserts test {
  if (!test) throw new Failure(status);
}

export function localReadPilot() {
  const env = process.env;
  return (
    !isHostedProduction() &&
    loopback.test(env.NEXT_PUBLIC_SUPABASE_URL || '') &&
    (env.SESSION_SECRET?.length || 0) >= 32
  );
}

export function local() {
  return localReadPilot() && isAbsolute(process.env.LEADS_PILOT_DIR || '');
}

export function isProductionMode() {
  const env = process.env;
  return (
    isHostedProduction() &&
    env.VERCEL_ENV !== 'preview' &&
    Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) &&
    (env.SESSION_SECRET?.length || 0) >= 32
  );
}

export function enabled() {
  const active = local() || isProductionMode();
  return {
    read: active && process.env.PARTNERSHIPS_READ === '1',
    send: active && process.env.PARTNERSHIPS_READ === '1' && process.env.PARTNERSHIPS_SEND === '1',
    projects: active && process.env.WORKZONE_HANDOFF === '1',
  };
}

export function defaultMailboxId(): string | null {
  if (local()) return mailboxId;
  const raw = (process.env.PARTNERSHIPS_MAILBOX_ID || '').trim();
  return UUID_RE.test(raw) ? raw : null;
}

export type Delivery = {
  draftId: string;
  version: number;
  reviewId: string;
  attachmentIds: string[];
  linkId: string;
  actor: string;
  sendRequestId: string;
  deliveryId?: string;
  state: 'provider_accepted' | 'delivered' | 'bounced' | 'uncertain_pending_reconcile' | 'not_accepted';
  sequence: number;
  stale?: boolean;
};
export type Status = {
  status: string;
  nextMilestone: string | null;
  approvedBlockers: string[];
  refreshedAt: string;
};
export type Handoff = {
  actor: string;
  approval: string;
  id: string;
  created: number;
  phase: 'preview' | 'pending' | 'created';
  projectId?: string;
  last?: Status;
};
export type Actor = {
  member: string;
  subject: string;
  mail: string;
  sessionId: string;
  expires: number;
  canSend?: boolean;
  canHandoffProjects?: boolean;
};
export type StaffBinding = {
  memberId: string;
  authUserId: string;
  mailActorId: string;
  canRead: boolean;
  canSend: boolean;
  canHandoffProjects: boolean;
};
export type Intent = { actor: Actor; action: string; linkVersion: number; until: number };
export type State = {
  link: {
    initializing?: boolean;
    id: string;
    version: number;
    active: boolean;
    sequence: number;
    parents: string[];
    mailboxId?: string;
    threadId?: string;
    linkActor?: { member: string; mail: string };
  };
  operations: Record<
    string,
    { candidateId?: string; expectedVersion: number; linkId: string; linkVersion: number; active: boolean }
  >;
  intents: Record<string, Intent>;
  reviews: Record<
    string,
    Pick<Delivery, 'actor' | 'draftId' | 'linkId' | 'version' | 'attachmentIds'> & { expires: number }
  >;
  deliveries: Record<string, Delivery>;
  events: Record<string, true>;
  pending: Record<string, string>;
  replies: Record<string, string>;
  handoffs: Record<string, Handoff>;
  exited: string[];
  loggedOut: Record<string, number>;
  workforce: Record<string, number>;
  replayNonces?: Record<string, number>;
};

export type WorkforceState = {
  exited: string[];
  loggedOut: Record<string, number>;
  workforce: Record<string, number>;
  events: Record<string, true>;
  replayNonces: Record<string, number>;
};

function initial(): State {
  return {
    link: { id: fixture(802), version: 1, active: true, sequence: 0, parents: [fixture(601)] },
    operations: {},
    intents: {},
    reviews: {},
    deliveries: {},
    events: {},
    pending: {},
    replies: {},
    handoffs: {},
    exited: [],
    loggedOut: {},
    workforce: {},
    replayNonces: {},
  };
}

export function initialProductionDealState(): State {
  return {
    link: { id: '', version: 1, active: false, sequence: 0, parents: [] },
    operations: {},
    intents: {},
    reviews: {},
    deliveries: {},
    events: {},
    pending: {},
    replies: {},
    handoffs: {},
    exited: [],
    loggedOut: {},
    workforce: {},
    replayNonces: {},
  };
}

function hydrateDealState(raw: unknown): State {
  const base = initialProductionDealState();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<State>;
  return {
    ...base,
    ...obj,
    link: { ...base.link, ...(obj.link || {}) },
    operations: obj.operations || {},
    intents: obj.intents || {},
    reviews: obj.reviews || {},
    deliveries: obj.deliveries || {},
    events: obj.events || {},
    pending: obj.pending || {},
    replies: obj.replies || {},
    handoffs: obj.handoffs || {},
    exited: Array.isArray(obj.exited) ? obj.exited : [],
    loggedOut: obj.loggedOut || {},
    workforce: obj.workforce || {},
    replayNonces: obj.replayNonces || {},
  };
}

function hydrateWorkforceState(raw: unknown): WorkforceState {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<WorkforceState>) : {};
  return {
    exited: Array.isArray(obj.exited) ? obj.exited : [],
    loggedOut: obj.loggedOut || {},
    workforce: obj.workforce || {},
    events: obj.events || {},
    replayNonces: obj.replayNonces || {},
  };
}

// Single local pilot tenant. No network or asynchronous work inside a transaction.
// Atomic replacement and exclusive directory creation also fence Next route workers.
export function transaction<T>(work: (state: State) => T): T {
  requireThat(local(), 404);
  const root = process.env.LEADS_PILOT_DIR!;
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const path = join(root, 'leads.json'),
    lock = path + '.lock';
  mkdirSync(lock);
  try {
    const state: State = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : initial();
    const result = work(state);
    const temp = path + '.' + randomUUID();
    writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flush: true });
    renameSync(temp, path);
    return result;
  } finally {
    rmdirSync(lock);
  }
}

export function revoked(member: string, sessionId?: string) {
  if (!local()) return false;
  return transaction((s) => s.exited.includes(member) || !!(sessionId && s.loggedOut[sessionId]));
}

export type SupabaseClientLike = {
  from: (table: string) => {
    select: (cols: string) => {
      eq: (col: string, val: unknown) => {
        maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
        eq: (col2: string, val2: unknown) => Promise<{
          data: Array<Record<string, unknown>> | null;
          error: { message: string } | null;
        }>;
      };
    };
    upsert: (
      row: Record<string, unknown>,
      opts?: { onConflict?: string; ignoreDuplicates?: boolean },
    ) => Promise<{ error: { message: string } | null }>;
    update: (patch: Record<string, unknown>) => {
      eq: (col1: string, val1: unknown) => {
        eq: (col2: string, val2: unknown) => {
          select: (cols: string) => {
            maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }>;
          };
        };
      };
    };
  };
};

const MAX_CAS_ATTEMPTS = 5;

function requireSb(explicit?: SupabaseClientLike): SupabaseClientLike {
  const sb = explicit || (getSupabaseAdmin() as unknown as SupabaseClientLike | null);
  requireThat(sb, 503);
  return sb;
}

function routingColumns(state: State) {
  return {
    active_mailbox_id: state.link.active && state.link.mailboxId ? state.link.mailboxId : null,
    active_thread_id: state.link.active && state.link.threadId ? state.link.threadId : null,
    active_link_id: state.link.active && state.link.id ? state.link.id : null,
  };
}

export async function withDealState<T>(
  opportunityId: string,
  work: (state: State) => T,
  client?: SupabaseClientLike,
): Promise<T> {
  if (!client && local()) {
    return transaction(work);
  }
  const sb = requireSb(client);
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    const res = await sb
      .from('partnerships_deal_state')
      .select('version,state')
      .eq('opportunity_id', opportunityId)
      .maybeSingle();
    requireThat(!res.error, 503);

    if (!res.data) {
      const init = initialProductionDealState();
      const ins = await sb
        .from('partnerships_deal_state')
        .upsert(
          {
            opportunity_id: opportunityId,
            version: 1,
            ...routingColumns(init),
            state: init,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'opportunity_id', ignoreDuplicates: true },
        );
      requireThat(!ins.error, 503);
      continue;
    }

    const version = Number(res.data.version);
    const state = hydrateDealState(res.data.state);
    const result = work(state);
    const upd = await sb
      .from('partnerships_deal_state')
      .update({
        version: version + 1,
        ...routingColumns(state),
        state,
        updated_at: new Date().toISOString(),
      })
      .eq('opportunity_id', opportunityId)
      .eq('version', version)
      .select('version')
      .maybeSingle();
    requireThat(!upd.error, 503);
    if (upd.data) return result;
  }
  throw new Failure(503);
}

export async function findActiveDealIdsForThread(
  targetMailboxId: string,
  targetThreadId: string,
  client?: SupabaseClientLike,
): Promise<string[]> {
  if (!client && local()) {
    return targetMailboxId === mailboxId && targetThreadId === threadId ? [dealId] : [];
  }
  const sb = requireSb(client);
  const res = await sb
    .from('partnerships_deal_state')
    .select('opportunity_id')
    .eq('active_mailbox_id', targetMailboxId)
    .eq('active_thread_id', targetThreadId);
  requireThat(!res.error, 503);
  return (res.data || [])
    .map((r) => (typeof r.opportunity_id === 'string' ? r.opportunity_id : ''))
    .filter((id) => UUID_RE.test(id));
}

export async function withWorkforceState<T>(
  work: (state: WorkforceState) => T,
  client?: SupabaseClientLike,
): Promise<T> {
  if (!client && local()) {
    return transaction((s) => {
      if (!s.replayNonces) s.replayNonces = {};
      const wf: WorkforceState = {
        exited: s.exited,
        loggedOut: s.loggedOut,
        workforce: s.workforce,
        events: s.events,
        replayNonces: s.replayNonces,
      };
      const result = work(wf);
      s.exited = wf.exited;
      s.loggedOut = wf.loggedOut;
      s.workforce = wf.workforce;
      s.events = wf.events;
      s.replayNonces = wf.replayNonces;
      return result;
    });
  }
  const sb = requireSb(client);
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
    const res = await sb
      .from('partnerships_workforce_state')
      .select('version,state')
      .eq('id', 'global')
      .maybeSingle();
    requireThat(!res.error, 503);

    if (!res.data) {
      const ins = await sb
        .from('partnerships_workforce_state')
        .upsert(
          {
            id: 'global',
            version: 1,
            state: hydrateWorkforceState(null),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id', ignoreDuplicates: true },
        );
      requireThat(!ins.error, 503);
      continue;
    }

    const version = Number(res.data.version);
    const wf = hydrateWorkforceState(res.data.state);
    const result = work(wf);
    const upd = await sb
      .from('partnerships_workforce_state')
      .update({
        version: version + 1,
        state: wf,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 'global')
      .eq('version', version)
      .select('version')
      .maybeSingle();
    requireThat(!upd.error, 503);
    if (upd.data) return result;
  }
  throw new Failure(503);
}

export async function isRevokedAsync(
  member: string,
  sessionId?: string,
  client?: SupabaseClientLike,
  opts?: { failClosed?: boolean },
): Promise<boolean> {
  if (!client && local()) return revoked(member, sessionId);
  if (!client && !isProductionMode()) return false;
  const sb = requireSb(client);
  const res = await sb
    .from('partnerships_workforce_state')
    .select('state')
    .eq('id', 'global')
    .maybeSingle();
  if (res.error) {
    if (opts?.failClosed) throw new Failure(503);
    if (
      !enabled().read &&
      !enabled().projects &&
      /relation|schema cache|does not exist|42P01/i.test(res.error.message)
    ) {
      return false;
    }
    return true;
  }
  if (!res.data) return false;
  const wf = hydrateWorkforceState(res.data.state);
  return wf.exited.includes(member) || Boolean(sessionId && wf.loggedOut[sessionId]);
}

export async function recordLogoutAsync(
  sessionId: string,
  exp: number,
  client?: SupabaseClientLike,
): Promise<void> {
  if (!client && !local() && !isProductionMode()) return;
  await withWorkforceState((wf) => {
    const nowSec = Math.floor(Date.now() / 1000);
    for (const [k, v] of Object.entries(wf.loggedOut)) {
      if (v <= nowSec) delete wf.loggedOut[k];
    }
    wf.loggedOut[sessionId] = exp;
  }, client);
}

export async function consumeReplayNonceAsync(
  nonce: string,
  at: number,
  ttlMs = 15_000,
  client?: SupabaseClientLike,
): Promise<boolean> {
  const now = Date.now();
  return withWorkforceState((wf) => {
    for (const [k, exp] of Object.entries(wf.replayNonces)) {
      if (exp <= now) delete wf.replayNonces[k];
    }
    if (wf.replayNonces[nonce] !== undefined) return false;
    wf.replayNonces[nonce] = at + ttlMs;
    return true;
  }, client);
}

const LOCAL_GRANTS: StaffBinding[] = [101, 102].map((n) => ({
  memberId: fixture(n),
  authUserId: fixture(n + 10),
  mailActorId: fixture(n + 100),
  canRead: true,
  canSend: n === 101,
  canHandoffProjects: n === 101,
}));

export async function getStaffBinding(
  memberId: string,
  client?: SupabaseClientLike,
): Promise<StaffBinding | null> {
  if (!client && localReadPilot()) {
    return LOCAL_GRANTS.find((g) => g.memberId === memberId) || null;
  }
  if (!client && !isProductionMode()) return null;
  const sb = requireSb(client);
  const res = await sb
    .from('partnerships_staff_bindings')
    .select('member_id,auth_user_id,mail_actor_id,can_read,can_send,can_handoff_projects')
    .eq('member_id', memberId)
    .maybeSingle();
  if (res.error || !res.data) return null;
  const row = res.data;
  if (
    typeof row.member_id !== 'string' ||
    typeof row.auth_user_id !== 'string' ||
    typeof row.mail_actor_id !== 'string'
  ) {
    return null;
  }
  return {
    memberId: row.member_id,
    authUserId: row.auth_user_id,
    mailActorId: row.mail_actor_id,
    canRead: Boolean(row.can_read),
    canSend: Boolean(row.can_send),
    canHandoffProjects: Boolean(row.can_handoff_projects),
  };
}

export async function findMemberIdByWorkzoneActorId(
  workzoneActorId: string,
  client?: SupabaseClientLike,
): Promise<string | null> {
  if (!client && !isProductionMode()) return null;
  const sb = requireSb(client);
  const res = await sb
    .from('partnerships_staff_bindings')
    .select('member_id')
    .eq('workzone_actor_id', workzoneActorId)
    .maybeSingle();
  if (res.error || !res.data || typeof res.data.member_id !== 'string') {
    return null;
  }
  return res.data.member_id;
}

export async function getApprovedDealScopeRecord(
  opportunityId: string,
  client?: SupabaseClientLike,
): Promise<Record<string, unknown> | null> {
  const sb = requireSb(client);
  const res = await sb
    .from('partnerships_deal_scopes')
    .select('*')
    .eq('opportunity_id', opportunityId)
    .maybeSingle();
  if (res.error || !res.data || !res.data.approved) return null;
  const row = res.data;
  return {
    approved: true,
    clientReference: row.client_reference,
    opportunityId: row.opportunity_id,
    ...(typeof row.name === 'string' && row.name ? { name: row.name } : {}),
    deliverables: row.deliverables,
    acceptanceRules: row.acceptance_rules,
    unit: row.unit,
    volume: row.volume,
    deadline: row.deadline,
    timeZone: row.time_zone,
    managerId: row.manager_id,
    staffingNeeds: row.staffing_needs,
    ...(Array.isArray(row.staffing) ? { staffing: row.staffing } : {}),
  };
}

export function dealLinkInfo(state: State, fallbackDealId?: string) {
  return {
    mailboxId: state.link.mailboxId || (local() && fallbackDealId === dealId ? mailboxId : ''),
    threadId: state.link.threadId || (local() && fallbackDealId === dealId ? threadId : ''),
  };
}
