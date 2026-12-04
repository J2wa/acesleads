import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageTeam } from '@/lib/auth';
import { db, toSafeSettings } from '@/lib/db';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageTeam(user)) {
    return jsonError('Only admins can generate or update the inbound mail webhook secret.', 403);
  }

  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'generate' | 'set' | 'clear';
      secret?: string;
    };

    const action = body.action || 'generate';
    let nextSecret = '';

    if (action === 'generate') {
      nextSecret = `aces_inb_${crypto.randomBytes(24).toString('hex')}`;
    } else if (action === 'set') {
      nextSecret = (body.secret || '').trim();
      if (nextSecret.length < 16) {
        return jsonError('Webhook secret must be at least 16 characters long.', 400);
      }
    } else if (action === 'clear') {
      nextSecret = '';
    }

    const updated = await db.updateSettings({
      inbound_mail_secret: nextSecret,
      updated_by: user.id,
    });

    return jsonOk({
      ok: true,
      secret: action === 'clear' ? '' : nextSecret,
      settings: toSafeSettings(updated),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update inbound mail secret.';
    return jsonError(message, 500);
  }
}
