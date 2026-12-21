import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../auth';
import { db } from '../db';
import { parsePeerOrigin } from '../service-origins';
import {
  type Actor,
  dealId,
  enabled,
  getStaffBinding,
  isProductionMode,
  isRevokedAsync,
  localReadPilot,
  owner,
  requireThat,
} from './store';

export function canRead() {
  const env = process.env;
  return (
    env.PARTNERSHIPS_READ === '1' &&
    (localReadPilot() || isProductionMode()) &&
    Boolean(parsePeerOrigin(env.PARTNERSHIPS_MAIL_ORIGIN)) &&
    (env.SESSION_SECRET?.length || 0) >= 32 &&
    (env.PARTNERSHIPS_READ_KEY?.length || 0) >= 32 &&
    env.PARTNERSHIPS_READ_KEY !== env.SESSION_SECRET
  );
}

export async function verifyActor(actor: Actor, opportunityId?: string) {
  requireThat(
    db.getStorageMode() === 'supabase' &&
      Number.isSafeInteger(actor.expires) &&
      actor.expires > Date.now() / 1000 &&
      !(await isRevokedAsync(actor.member, actor.sessionId, undefined, { failClosed: true })),
    404,
  );
  const binding = await getStaffBinding(actor.member);
  requireThat(
    binding &&
      binding.authUserId === actor.subject &&
      binding.mailActorId === actor.mail,
    404,
  );
  const member = await db.findTeamMemberById(actor.member);
  requireThat(
    member?.active === true && member.id === actor.member && member.auth_user_id === actor.subject,
    404,
  );
  if (localReadPilot()) {
    const deal = await db.findOpportunityById(dealId);
    requireThat(deal?.id === dealId && deal.owner_id === owner, 404);
  } else if (opportunityId) {
    const deal = await db.findOpportunityById(opportunityId);
    requireThat(
      deal?.id === opportunityId &&
        (member.role === 'admin' || member.role === 'manager' || deal.owner_id === member.id),
      404,
    );
  }
  return {
    ...actor,
    canSend: binding.canSend,
    canHandoffProjects: binding.canHandoffProjects,
  };
}

export async function currentGrant(project = false, opportunityId?: string) {
  requireThat(project ? enabled().projects : canRead(), 404);
  const session = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value);
  requireThat(session?.uid && session.individualSubject, 404);
  const binding = await getStaffBinding(session.uid);
  requireThat(binding && binding.authUserId === session.individualSubject, 404);
  if (project) {
    requireThat(binding.canHandoffProjects, 404);
  } else {
    requireThat(binding.canRead, 404);
  }
  return verifyActor(
    {
      member: binding.memberId,
      subject: binding.authUserId,
      mail: binding.mailActorId,
      sessionId: session.sessionId || '',
      expires: session.exp,
      canSend: binding.canSend,
      canHandoffProjects: binding.canHandoffProjects,
    },
    opportunityId,
  );
}
