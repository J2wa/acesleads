import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { db } from '@/lib/db';
import { verifyWorkzoneScope } from '@/lib/partnerships/projects';
import {
  consumeReplayNonceAsync,
  isProductionMode,
  isRevokedAsync,
  local,
} from '@/lib/partnerships/store';

const headers = { 'Cache-Control': 'private, no-store' };
const json = (data: unknown, status = 200) => Response.json(data, { status, headers });

function serviceKey(): string | null {
  const key = (process.env.WZ_LEADS_SERVICE_KEY || '').trim();
  return key.length >= 32 ? key : null;
}

function verifySig(rawBody: string, sig: string): boolean {
  const key = serviceKey();
  if (!key || !/^[a-f0-9]{64}$/.test(sig)) return false;
  const expected = createHmac('sha256', key).update(rawBody).digest('hex');
  return timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

const payloadSchema = z.strictObject({
  handoffId: z.uuid(),
  opportunityId: z.uuid(),
  actorId: z.uuid(),
  appointment: z.boolean(),
});

export async function POST(req: Request) {
  if (!(local() || isProductionMode()) || db.getStorageMode() !== 'supabase' || !serviceKey()) {
    return json({ error: 'Unavailable' }, 404);
  }
  const rawBody = await req.text();
  if (rawBody.length > 16_000) return json({ error: 'Payload too large' }, 400);
  const sig = req.headers.get('x-wz-leads-sig') || '';
  if (!verifySig(rawBody, sig)) return json({ error: 'Unauthorized' }, 403);

  let envelope: { at?: unknown; nonce?: unknown; payload?: unknown };
  try {
    envelope = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }
  if (
    !Number.isSafeInteger(envelope.at) ||
    Math.abs(Date.now() - (envelope.at as number)) >= 15_000 ||
    typeof envelope.nonce !== 'string' ||
    envelope.nonce.length < 8 ||
    !(await consumeReplayNonceAsync('scope-verify:' + envelope.nonce, envelope.at as number))
  ) {
    return json({ error: 'Stale or replayed request' }, 403);
  }

  let parsed: z.infer<typeof payloadSchema>;
  try {
    parsed = payloadSchema.parse(envelope.payload);
  } catch {
    return json({ error: 'Invalid payload' }, 400);
  }

  const snapshot = await verifyWorkzoneScope(parsed);
  if (!snapshot) return json({ error: 'Scope not approved' }, 403);

  // Verify the Leads owner/actor is still active and not exited in Leads DB.
  const memberId = parsed.appointment ? snapshot.creator : parsed.actorId;
  const member = await db.findTeamMemberById(memberId);
  let exited = true;
  try {
    exited = await isRevokedAsync(memberId, undefined, undefined, { failClosed: true });
  } catch {
    return json({ error: 'Revocation check unavailable' }, 503);
  }
  if (!member || !member.active || exited) {
    return json({ error: 'Forbidden' }, 403);
  }

  return json(snapshot);
}
