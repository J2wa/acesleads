import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

export const fixture = (n: number) => '00000000-0000-4000-8000-000000000' + n;
export const dealId = fixture(301),
  threadId = fixture(501),
  mailboxId = fixture(401);
export const owner = fixture(101);
export const loopback = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/;

export class Failure extends Error {
  constructor(public status = 403) {
    super('Action unavailable');
  }
}
export function requireThat(test: unknown, status = 403): asserts test {
  if (!test) throw new Failure(status);
}

export function local() {
  const env = process.env;
  return (
    !env.VERCEL &&
    isAbsolute(env.LEADS_PILOT_DIR || '') &&
    loopback.test(env.NEXT_PUBLIC_SUPABASE_URL || '') &&
    (env.SESSION_SECRET?.length || 0) >= 32
  );
}
export function enabled() {
  return {
    read: local() && process.env.PARTNERSHIPS_READ === '1',
    send: local() && process.env.PARTNERSHIPS_READ === '1' && process.env.PARTNERSHIPS_SEND === '1',
    projects: local() && process.env.WORKZONE_HANDOFF === '1',
  };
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
export type Actor = { member: string; subject: string; mail: string; sessionId: string; expires: number };
export type Intent = { actor: Actor; action: string; linkVersion: number; until: number };
export type State = {
  link: {
    initializing?: boolean;
    id: string;
    version: number;
    active: boolean;
    sequence: number;
    parents: string[];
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
