import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../auth';
import { db } from '../db';
import { type Actor, dealId, enabled, fixture, loopback, owner, requireThat, revoked } from './store';

const grants = [101, 102].map((n) => ({
  member: fixture(n),
  subject: fixture(n + 10),
  mail: fixture(n + 100),
}));

export function canRead() {
  const env = process.env;
  return (
    env.PARTNERSHIPS_READ === '1' &&
    !env.VERCEL &&
    loopback.test(env.NEXT_PUBLIC_SUPABASE_URL || '') &&
    loopback.test(env.PARTNERSHIPS_MAIL_ORIGIN || '') &&
    (env.SESSION_SECRET?.length || 0) >= 32 &&
    (env.PARTNERSHIPS_READ_KEY?.length || 0) >= 32 &&
    env.PARTNERSHIPS_READ_KEY !== env.SESSION_SECRET
  );
}

export async function verifyActor(actor: Actor) {
  requireThat(
    db.getStorageMode() === 'supabase' &&
      Number.isSafeInteger(actor.expires) &&
      actor.expires > Date.now() / 1000 &&
      !revoked(actor.member, actor.sessionId),
    404,
  );
  requireThat(
    grants.some((g) => g.member === actor.member && g.subject === actor.subject && g.mail === actor.mail),
    404,
  );
  const member = await db.findTeamMemberById(actor.member);
  requireThat(
    member?.active === true && member.id === actor.member && member.auth_user_id === actor.subject,
    404,
  );
  const deal = await db.findOpportunityById(dealId);
  requireThat(deal?.id === dealId && deal.owner_id === owner, 404);
  return actor;
}

export async function currentGrant(project = false) {
  requireThat(project ? enabled().projects : canRead(), 404);
  const session = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value);
  const grant = grants.find((g) => g.member === session?.uid && g.subject === session.individualSubject);
  requireThat(session && grant, 404);
  return verifyActor({ ...grant, sessionId: session.sessionId || '', expires: session.exp });
}
