import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageTeam } from '@/lib/auth';
import { db, toSafeSettings } from '@/lib/db';
import { testGeminiConnection } from '@/lib/gemini';

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageTeam(user)) {
    return jsonError('Only admins can update workspace and Gemini API settings.', 403);
  }

  try {
    const body = (await req.json()) as {
      gemini_api_key?: string;
      clear_gemini_key?: boolean;
      gemini_model?: string;
      stale_stage_days?: number;
      allowed_domain?: string;
    };

    const patch: Record<string, unknown> = { updated_by: user.id };
    if (body.clear_gemini_key) {
      patch.gemini_api_key = '';
    } else if (body.gemini_api_key && body.gemini_api_key.trim()) {
      patch.gemini_api_key = body.gemini_api_key.trim();
    }
    if (body.gemini_model?.trim()) {
      patch.gemini_model = body.gemini_model.trim();
    }
    if (body.stale_stage_days !== undefined) {
      const days = Math.max(2, Math.min(60, Number(body.stale_stage_days) || 10));
      patch.stale_stage_days = days;
    }
    if (body.allowed_domain?.trim()) {
      patch.allowed_domain = body.allowed_domain.trim().toLowerCase().replace(/^@/, '');
    }

    const updated = await db.updateSettings(patch);
    return jsonOk({ settings: toSafeSettings(updated) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update settings.';
    return jsonError(message, 500);
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      gemini_api_key?: string;
      gemini_model?: string;
    };
    const effective = await db.getEffectiveGeminiConfig();
    const apiKey = body.gemini_api_key?.trim() || effective.apiKey;
    const model = body.gemini_model?.trim() || effective.model;

    if (!apiKey) {
      return jsonError('No Gemini API key entered or configured in environment.', 400);
    }

    const result = await testGeminiConnection(apiKey, model);
    return jsonOk(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini connection test failed.';
    return jsonError(message, 400);
  }
}
