import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { db } from '../db';
import { isHostedProduction } from '../service-origins';
import { callWorkzoneHandoff, hasLiveWorkzone, simulatorRoot } from './projects';
import {
  findMemberIdByWorkzoneActorId,
  fixture,
  isProductionMode,
  local,
  requireThat,
  transaction,
  withWorkforceState,
} from './store';

// Bind the mapped staff ID to the existing Leads member AND auth subject.
// Company-exit revocation stays available even when WORKZONE_HANDOFF=0.
export async function exitEvent(req: Request) {
  const live = hasLiveWorkzone();
  requireThat(live || !isHostedProduction(), 503);
  const root = live ? null : simulatorRoot();
  const key = process.env.P4_EXIT_KEY;
  requireThat(
    (local() || isProductionMode()) &&
      db.getStorageMode() === 'supabase' &&
      key &&
      key.length >= 32 &&
      ![process.env.SESSION_SECRET, process.env.P4_MAIL_KEY, process.env.PARTNERSHIPS_READ_KEY].includes(key),
  );
  const raw = await req.text(),
    signature = req.headers.get('x-pilot-signature') || '';
  requireThat(
    raw.length < 2048 &&
      /^[a-f0-9]{64}$/.test(signature) &&
      timingSafeEqual(
        Buffer.from(signature),
        Buffer.from(createHmac('sha256', key).update(raw).digest('hex')),
      ),
  );
  const ev = z
    .strictObject({
      v: z.literal(1),
      id: z.uuid(),
      source: z.literal('workzone'),
      type: z.enum(['company.exit', 'project.removed']),
      sequence: z.int().positive(),
      occurredAt: z.iso.datetime(),
      recordIds: z.strictObject({ staffId: z.uuid(), projectId: z.uuid().optional() }),
    })
    .parse(JSON.parse(raw));
  if (ev.type === 'project.removed') return { result: 'ignored' };
  const staff = ev.recordIds.staffId;
  const n = local() ? [101, 102, 103].find((i) => fixture(i) === staff) : undefined;
  requireThat(!ev.recordIds.projectId, 404);
  if (local() && !live) {
    requireThat(n, 404);
  }
  const prior = await withWorkforceState((wf) => ({
    sequence: wf.workforce[staff] || 0,
    seen: wf.events['workzone:' + ev.id],
    revoked: wf.exited.includes(staff),
  }));
  if (prior.seen || prior.sequence >= ev.sequence)
    return { result: 'ignored', revoked: prior.revoked };

  // Confirm current company state even on contiguous delivery. A missing snapshot never grants access.
  let verifiedSequence: number;
  if (live) {
    const res = await callWorkzoneHandoff({
      op: 'exit.status',
      staffId: staff,
      minSequence: ev.sequence,
    });
    requireThat(res.ok, 503);
    const current = z
      .object({ staffId: z.literal(staff), exited: z.literal(true), sequence: z.int().min(ev.sequence) })
      .safeParse(await res.json());
    requireThat(current.success, 503);
    verifiedSequence = current.data.sequence;
  } else {
    const current = z
      .object({ staffId: z.literal(staff), exited: z.literal(true), sequence: z.int().min(ev.sequence) })
      .safeParse(JSON.parse(readFileSync(join(root!, staff + '.exit.json'), 'utf8')));
    requireThat(current.success, 503);
    verifiedSequence = current.data.sequence;
  }

  const memberId = (await findMemberIdByWorkzoneActorId(staff)) || staff;
  const member = await db.findTeamMemberById(memberId);
  if (!member) {
    // Non-Leads employee (e.g. E1) verified as exited in Workzone: record exit fence and confirm zero Leads access.
    if (local()) requireThat(!n, 404);
    if (local()) {
      transaction((s) => {
        for (const [id, intent] of Object.entries(s.intents))
          if (intent.actor.member === staff || intent.actor.member === memberId) delete s.intents[id];
      });
    }
    return withWorkforceState((wf) => {
      if (!wf.exited.includes(staff)) wf.exited.push(staff);
      if (!wf.exited.includes(memberId)) wf.exited.push(memberId);
      wf.events['workzone:' + ev.id] = true;
      wf.workforce[staff] = Math.max(wf.workforce[staff] || 0, verifiedSequence);
      wf.workforce[memberId] = Math.max(wf.workforce[memberId] || 0, verifiedSequence);
      return { result: 'applied', revoked: true, noLeadsAccount: true, sequence: wf.workforce[staff] };
    });
  }

  if (local() && n) {
    requireThat(member.id === memberId && member.auth_user_id === fixture(n + 10), 404);
  }
  await withWorkforceState((wf) => {
    if (!wf.exited.includes(staff)) wf.exited.push(staff);
    if (!wf.exited.includes(memberId)) wf.exited.push(memberId);
  });
  if (local()) {
    transaction((s) => {
      for (const [id, intent] of Object.entries(s.intents))
        if (intent.actor.member === staff || intent.actor.member === memberId) delete s.intents[id];
    });
  }
  // Leads invitations are pre-created member rows, including rows with no last login.
  if (member.active) await db.updateTeamMember(memberId, { active: false });
  requireThat((await db.findTeamMemberById(memberId))?.active === false, 503);
  return withWorkforceState((wf) => {
    wf.events['workzone:' + ev.id] = true;
    wf.workforce[staff] = Math.max(wf.workforce[staff] || 0, verifiedSequence);
    wf.workforce[memberId] = Math.max(wf.workforce[memberId] || 0, verifiedSequence);
    return { result: 'applied', revoked: true, sequence: wf.workforce[staff] };
  });
}
