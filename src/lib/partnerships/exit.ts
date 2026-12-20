import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { db } from '../db';
import { callWorkzoneHandoff, hasLiveWorkzone, simulatorRoot } from './projects';
import { fixture, local, requireThat, transaction } from './store';

// Test adapter. Bind the mapped staff ID to the existing Leads member AND auth subject.
// Company-exit revocation stays available even when WORKZONE_HANDOFF=0.
export async function exitEvent(req: Request) {
  const live = hasLiveWorkzone();
  const root = live ? null : simulatorRoot();
  const key = process.env.P4_EXIT_KEY;
  requireThat(
    local() &&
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
  const n = [101, 102, 103].find((i) => fixture(i) === staff);
  requireThat(!ev.recordIds.projectId, 404);
  if (!live) {
    requireThat(n, 404);
  }
  const prior = transaction((s) => ({
    sequence: s.workforce[staff] || 0,
    seen: s.events['workzone:' + ev.id],
  }));
  if (prior.seen || prior.sequence >= ev.sequence)
    return { result: 'ignored', revoked: transaction((s) => s.exited.includes(staff)) };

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

  const member = await db.findTeamMemberById(staff);
  if (!member) {
    // Non-Leads employee (e.g. E1) verified as exited in Workzone: record exit fence and confirm zero Leads access.
    requireThat(!n, 404);
    return transaction((s) => {
      if (!s.exited.includes(staff)) s.exited.push(staff);
      for (const [id, intent] of Object.entries(s.intents))
        if (intent.actor.member === staff) delete s.intents[id];
      s.events['workzone:' + ev.id] = true;
      s.workforce[staff] = Math.max(s.workforce[staff] || 0, verifiedSequence);
      return { result: 'applied', revoked: true, noLeadsAccount: true, sequence: s.workforce[staff] };
    });
  }

  if (n) {
    requireThat(member.id === staff && member.auth_user_id === fixture(n + 10), 404);
  }
  transaction((s) => {
    if (!s.exited.includes(staff)) s.exited.push(staff);
    for (const [id, intent] of Object.entries(s.intents))
      if (intent.actor.member === staff) delete s.intents[id];
  });
  // Leads invitations are pre-created member rows, including rows with no last login.
  if (member.active) await db.updateTeamMember(staff, { active: false });
  requireThat((await db.findTeamMemberById(staff))?.active === false, 503);
  return transaction((s) => {
    s.events['workzone:' + ev.id] = true;
    s.workforce[staff] = Math.max(s.workforce[staff] || 0, verifiedSequence);
    return { result: 'applied', revoked: true, sequence: s.workforce[staff] };
  });
}
