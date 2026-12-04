import { NextRequest } from 'next/server';
import { jsonError, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { createDealCoachStream } from '@/lib/gemini-tools';

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_id?: string;
      message?: string;
      previous_interaction_id?: string;
      use_google_search?: boolean;
    };

    const companyId = body.company_id?.trim();
    const message = body.message?.trim();
    if (!companyId) return jsonError('company_id is required.', 400);
    if (!message) return jsonError('message is required.', 400);

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add it in Team & Settings → Gemini AI.',
        400
      );
    }

    const [companies, contacts, opportunities, outreachLogs] = await Promise.all([
      db.listCompanies(),
      db.listContacts(),
      db.listOpportunities(),
      db.listOutreachLogs(),
    ]);

    const company = companies.find((c) => c.id === companyId);
    if (!company) return jsonError('Company record not found.', 404);

    const stream = await createDealCoachStream(apiKey, model, {
      ctx: {
        company,
        contacts: contacts.filter((c) => c.company_id === companyId),
        opportunities: opportunities.filter((o) => o.company_id === companyId),
        outreachLogs: outreachLogs
          .filter((l) => l.company_id === companyId)
          .sort((a, b) => b.sent_at.localeCompare(a.sent_at)),
      },
      senderName: user.full_name,
      message,
      previousInteractionId: body.previous_interaction_id?.trim() || undefined,
      useGoogleSearch: body.use_google_search !== false,
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        const sendEvent = (payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        };

        try {
          let interactionId = '';
          const citations: Array<{ title: string; url: string }> = [];
          const seenUrls = new Set<string>();

          for await (const event of stream) {
            if (event.event_type === 'interaction.created') {
              interactionId = event.interaction?.id || interactionId;
              sendEvent({ type: 'meta', interaction_id: interactionId, model });
            } else if (event.event_type === 'step.start') {
              if (event.step?.type === 'google_search_call') {
                sendEvent({ type: 'status', label: 'Searching Google for live intel…' });
              }
            } else if (event.event_type === 'step.delta') {
              const delta = event.delta;
              if (delta.type === 'text' && delta.text) {
                sendEvent({ type: 'delta', text: delta.text });
              } else if (delta.type === 'text_annotation_delta' && delta.annotations) {
                for (const ann of delta.annotations) {
                  if (ann.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
                    seenUrls.add(ann.url);
                    citations.push({ title: ann.title || ann.url, url: ann.url });
                  }
                }
              }
            } else if (event.event_type === 'interaction.completed') {
              interactionId = event.interaction?.id || interactionId;
              sendEvent({
                type: 'done',
                interaction_id: interactionId,
                model,
                citations,
                total_tokens: event.interaction?.usage?.total_tokens ?? 0,
              });
            } else if (event.event_type === 'error') {
              sendEvent({
                type: 'error',
                error: event.error?.message || 'Deal Coach stream error.',
              });
            }
          }
        } catch (err) {
          sendEvent({
            type: 'error',
            error: err instanceof Error ? err.message : 'Deal Coach stream interrupted.',
          });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(readable, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Deal Coach request failed.';
    return jsonError(message, 500);
  }
}
