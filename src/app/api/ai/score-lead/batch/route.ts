import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { scoreLeadWithGeminiDecisions } from '@/lib/gemini-decisions';
import type { BatchLeadScoreItem } from '@/lib/types';

const MAX_BATCH_SIZE = 20;
const CONCURRENCY = 4;

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as { company_ids?: string[] };
    const uniqueIds = Array.from(
      new Set((body.company_ids || []).map((id) => String(id).trim()).filter(Boolean))
    ).slice(0, MAX_BATCH_SIZE);

    if (uniqueIds.length === 0) {
      return jsonError('Select at least one company to batch score.', 400);
    }

    const { apiKey } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add it in Team & Settings → Gemini AI to run batch scoring.',
        400
      );
    }

    const [companies, contacts, opportunities, outreachLogs] = await Promise.all([
      db.listCompanies(),
      db.listContacts(),
      db.listOpportunities(),
      db.listOutreachLogs(),
    ]);

    const companyMap = new Map(companies.map((c) => [c.id, c]));
    const results: BatchLeadScoreItem[] = new Array(uniqueIds.length);
    let cursor = 0;

    async function worker() {
      while (cursor < uniqueIds.length) {
        const idx = cursor++;
        const companyId = uniqueIds[idx];
        const company = companyMap.get(companyId);
        if (!company) {
          results[idx] = {
            company_id: companyId,
            company_name: 'Unknown company',
            score: null,
            error: 'Company record not found.',
          };
          continue;
        }
        try {
          const score = await scoreLeadWithGeminiDecisions(apiKey, {
            company,
            contacts: contacts.filter((c) => c.company_id === companyId),
            opportunities: opportunities.filter((o) => o.company_id === companyId),
            outreachLogs: outreachLogs
              .filter((l) => l.company_id === companyId)
              .sort((a, b) => b.sent_at.localeCompare(a.sent_at)),
          });
          results[idx] = {
            company_id: company.id,
            company_name: company.name,
            score,
          };
        } catch (err) {
          results[idx] = {
            company_id: company.id,
            company_name: company.name,
            score: null,
            error: err instanceof Error ? err.message : 'Scoring failed.',
          };
        }
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, uniqueIds.length) }, () => worker())
    );

    results.sort(
      (a, b) =>
        (b.score?.outreach_readiness.normalized_score ?? -1) -
        (a.score?.outreach_readiness.normalized_score ?? -1)
    );

    return jsonOk({
      results,
      scored_count: results.filter((r) => r.score !== null).length,
      failed_count: results.filter((r) => r.score === null).length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch lead scoring failed.';
    return jsonError(message, 500);
  }
}
