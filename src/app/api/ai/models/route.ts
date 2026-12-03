import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { listAvailableGeminiModels } from '@/lib/gemini';

export async function GET() {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonOk({ models: [], currentModel: model, configured: false });
    }
    const models = await listAvailableGeminiModels(apiKey);
    return jsonOk({ models, currentModel: model, configured: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch Gemini models.';
    return jsonError(message, 400);
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json().catch(() => ({}))) as { gemini_api_key?: string };
    const effective = await db.getEffectiveGeminiConfig();
    const apiKey = body.gemini_api_key?.trim() || effective.apiKey;
    if (!apiKey) {
      return jsonError('Enter or configure a Gemini API key to load available models.', 400);
    }
    const models = await listAvailableGeminiModels(apiKey);
    return jsonOk({ models, currentModel: effective.model, configured: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch Gemini models.';
    return jsonError(message, 400);
  }
}
