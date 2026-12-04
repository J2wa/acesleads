import { GoogleGenAI } from '@google/genai';
import { SERVICE_LINE_MAP } from './constants';
import { formatEmailBody } from './email-format';
import {
  DEFAULT_GEMINI_MODEL,
  ensureTeamGreeting,
  extractJsonBlock,
  normalizeGeminiModel,
} from './gemini';
import { GEMINI_DECISION_MODEL } from './gemini-decisions';
import type {
  Company,
  CompanyContactSearchResult,
  CompanyOfferFitCheck,
  Contact,
  DeepResearchPollResult,
  FitCheckVerdict,
  FollowUpTouch,
  FoundContactEmail,
  FoundContactForm,
  FoundOutreachOption,
  Opportunity,
  OpportunityStage,
  OutreachLog,
  ReplyClassificationResult,
  ReplyStatus,
  ServiceLine,
  StaleDealRescueDraft,
} from './types';

export const DEEP_RESEARCH_AGENT = 'deep-research-preview-04-2026';

export interface CompanyCrmContext {
  company: Company;
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
}

function formatTeamLabel(companyName: string): string {
  const clean = companyName.trim() || 'Prospect';
  return /\bteam$/i.test(clean) ? clean : `${clean} team`;
}

function buildCompactAccountDossier(ctx: CompanyCrmContext): string {
  const { company, contacts, opportunities, outreachLogs } = ctx;
  const serviceLabels = company.service_fit
    .map((s) => SERVICE_LINE_MAP[s]?.label || s)
    .join(', ');
  const contactLines = contacts
    .slice(0, 6)
    .map(
      (c) =>
        `- ${c.full_name} (${c.role || 'Contact'}) | email: ${c.email || 'none'} | prefers: ${c.preferred_channel}`
    )
    .join('\n');
  const oppLines = opportunities
    .slice(0, 6)
    .map(
      (o) =>
        `- ${o.title} | stage: ${o.stage} | value: $${o.estimated_value} | next: ${o.next_action || 'none'} (${o.next_action_date || 'undated'})`
    )
    .join('\n');
  const logLines = outreachLogs
    .slice(0, 6)
    .map(
      (l) =>
        `- [${l.sent_at.slice(0, 10)}] ${l.channel} | status: ${l.reply_status} | subj: ${l.subject || '(none)'} | summary: ${l.pitch_summary}${l.outcome ? ` | outcome: ${l.outcome}` : ''}`
    )
    .join('\n');

  return [
    `Company: ${company.name} (${company.website || company.domain || 'no website'})`,
    `Industry: ${company.industry || 'Unknown'} | Region: ${company.region || 'Global'} | Size: ${company.company_size || 'Unknown'}`,
    `Priority: ${company.priority || 'Unset'} | Fit Tier: ${company.fit_tier} | Funding: ${company.recent_funding || 'None'}${company.funding_date ? ` (${company.funding_date})` : ''}`,
    `ACES Service Fit: ${serviceLabels || 'Unassigned'}`,
    `Buying Signal: ${company.buying_signal || 'None recorded'}`,
    `Proposed Pitch: ${company.proposed_pitch || 'None recorded'}`,
    company.source_post_title || company.source_post_excerpt
      ? `Source Evidence: ${company.source_post_title || ''} — ${company.source_post_excerpt || ''}`
      : '',
    company.notes ? `Notes:\n${company.notes.slice(0, 1200)}` : '',
    `Contacts:\n${contactLines || '- None recorded'}`,
    `Opportunities:\n${oppLines || '- None recorded'}`,
    `Recent Outreach Timeline:\n${logLines || '- No outreach logged yet'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

// ============================================================================
// TOOL 2: Stateful AI Deal Coach & Objection Handler (gemini-4-hydrogen + Search)
// ============================================================================
export function buildDealCoachSystemInstruction(
  ctx: CompanyCrmContext,
  senderName: string
): string {
  const teamLabel = formatTeamLabel(ctx.company.name);
  return `You are the ACES Intelligence Deal Coach & B2B Outbound Strategist assisting ${senderName}.
ACES Intelligence (acesintelligence.xyz) delivers 4 core service lines from the Philippines with global delivery:
1. Annotation & Data Collection (multimodal speech, Tagalog/SEA multilingual, video, egocentric robotics capture, audio/music QA, SFT datasets)
2. Model Evaluation (RLHF, VLM reasoning, rubric co-design, domain-expert evaluation in medical/PT, legal, finance, engineering)
3. Business Systems (internal web tooling, QA dashboards, workflow automation)
4. AI Agents (custom digital employees for inbox triage, research, reporting, and follow-ups)

RULES:
- Be concise, tactical, zero-fluff, and grounded in the CRM context below plus live Google Search when checking current company news, funding, or hiring.
- Whenever you draft any email or outreach message, ALWAYS open by addressing the company as a team ("Hi ${teamLabel},") — NEVER address an individual person by name.
- Give concrete next moves (e.g., 50-sample calibration pilot scope, exact objection counters, pricing/SLA framing, or live signal hooks).

CRM ACCOUNT CONTEXT:
${buildCompactAccountDossier(ctx)}`;
}

export async function createDealCoachStream(
  apiKey: string,
  model: string,
  params: {
    ctx: CompanyCrmContext;
    senderName: string;
    message: string;
    previousInteractionId?: string;
    useGoogleSearch?: boolean;
  }
) {
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
  const systemInstruction = buildDealCoachSystemInstruction(params.ctx, params.senderName);

  // Note: system_instruction and tools are interaction-scoped, so we pass them every turn
  return ai.interactions.create({
    model: resolvedModel,
    input: params.message,
    ...(params.previousInteractionId
      ? { previous_interaction_id: params.previousInteractionId }
      : {}),
    system_instruction: systemInstruction,
    ...(params.useGoogleSearch !== false ? { tools: [{ type: 'google_search' }] } : {}),
    generation_config: { thinking_level: 'low' },
    store: true,
    stream: true,
  });
}

// ============================================================================
// TOOL 3: Deep Research Account Dossier (deep-research-preview-04-2026)
// ============================================================================
export async function startDeepResearchDossier(
  apiKey: string,
  ctx: CompanyCrmContext,
  focusPrompt?: string
): Promise<{ interaction_id: string; status: string; agent: string }> {
  const ai = new GoogleGenAI({
    apiKey: apiKey.trim(),
    apiVersion: 'v1beta',
  });

  const input = `Prepare an executive B2B Account Intelligence Dossier on "${ctx.company.name}" (${ctx.company.website || ctx.company.domain || 'website unknown'}) for ACES Intelligence (acesintelligence.xyz — multimodal AI data annotation, RLHF/domain-expert model evaluation, internal business web systems, and custom AI agents).

EXISTING CRM CONTEXT:
${buildCompactAccountDossier(ctx)}
${focusPrompt?.trim() ? `\nSPECIFIC RESEARCH FOCUS:\n${focusPrompt.trim()}\n` : ''}
Produce a crisp, structured markdown dossier with citations covering:
1. **Executive Buying Signal Summary** (2–3 concrete sentences we can copy directly into our CRM buying signal field)
2. **Funding, Growth & Recent News** (rounds, investors, dates, product launches)
3. **Key Leadership & Target Buyer Roles** (Founders, CTO, Head of AI/Data/Ops, Engineering/Product leads)
4. **AI / Data Stack & Active Hiring Signals** (models, modalities, open roles indicating data/eval/automation bottlenecks)
5. **Recommended ACES Pilot Offer** (exact 50-sample calibration pilot or workflow/agent wedge, target service line, and positioning angle)`;

  const interaction = await ai.interactions.create({
    agent: DEEP_RESEARCH_AGENT,
    input,
    background: true,
  });

  return {
    interaction_id: interaction.id,
    status: interaction.status || 'in_progress',
    agent: DEEP_RESEARCH_AGENT,
  };
}

function extractBuyingSignalFromDossier(report: string): string {
  const clean = report.trim();
  if (!clean) return '';
  // Try to capture the Executive Buying Signal Summary section first
  const sectionMatch = clean.match(
    /(?:#+\s*1?\.?\s*\*?\*?Executive Buying Signal Summary\*?\*?[\s\S]*?\n)([\s\S]{30,520}?)(?:\n#+|\n\*\*2\.|$)/i
  );
  if (sectionMatch?.[1]) {
    return sectionMatch[1]
      .replace(/^[-*]\s+/gm, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 420);
  }
  const firstParagraph = clean
    .split(/\n\n+/)
    .map((p) => p.replace(/^#+\s+.*$/gm, '').trim())
    .find((p) => p.length > 40);
  return (firstParagraph || clean).replace(/\s+/g, ' ').slice(0, 380);
}

export async function pollDeepResearchDossier(
  apiKey: string,
  interactionId: string
): Promise<DeepResearchPollResult> {
  const ai = new GoogleGenAI({
    apiKey: apiKey.trim(),
    apiVersion: 'v1beta',
  });

  const interaction = await ai.interactions.get(interactionId);
  const report = (interaction.output_text || '').trim();
  const status = interaction.status || 'in_progress';

  return {
    interaction_id: interaction.id,
    agent: DEEP_RESEARCH_AGENT,
    status,
    report,
    buying_signal_summary: status === 'completed' ? extractBuyingSignalFromDossier(report) : '',
    error:
      status === 'failed' || status === 'cancelled'
        ? `Deep Research ${status}.`
        : undefined,
  };
}

// ============================================================================
// TOOL 4: Inbound Reply Classifier + Auto-Follow-Up (gemini-decision-1 + gemini-4-hydrogen)
// ============================================================================
function clampProb(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export async function classifyInboundReplyWithGemini(
  apiKey: string,
  model: string,
  params: {
    ctx: CompanyCrmContext;
    replyText: string;
    senderName: string;
    originalSubject?: string;
  }
): Promise<ReplyClassificationResult> {
  const cleanKey = apiKey.trim();
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
  const decisionClient = new GoogleGenAI({ apiKey: cleanKey, apiVersion: 'v1beta' });
  const genClient = new GoogleGenAI({ apiKey: cleanKey });
  const teamLabel = formatTeamLabel(params.ctx.company.name);

  const decisionInput = JSON.stringify(
    {
      company: params.ctx.company.name,
      industry: params.ctx.company.industry,
      service_fit: params.ctx.company.service_fit,
      original_subject: params.originalSubject || '',
      inbound_reply: params.replyText.trim(),
    },
    null,
    2
  );

  // Step 1: Calibrated classification via Decisions API (0 output tokens)
  const decisionRes = await decisionClient.decisions.create({
    model: GEMINI_DECISION_MODEL,
    input: decisionInput,
    questions: {
      reply_status: {
        type: 'choice',
        instructions:
          'Classify the sentiment and intent of `inbound_reply` to an ACES Intelligence B2B outreach email.',
        criteria: {
          meeting_booked:
            'Prospect explicitly agreed to a call/meeting, proposed times, or shared a calendar link.',
          positive:
            'Prospect expressed interest, asked for pricing/deck/pilot details, or introduced a colleague.',
          neutral:
            'Informational response, referral without strong interest, out-of-office, or non-committal reply.',
          objection:
            'Prospect raised a blocker (no budget, bad timing, in-house team, already have a vendor, or not interested).',
          no_response: 'Auto-bounce, undeliverable notice, or completely empty/irrelevant auto-reply.',
        },
      },
      recommended_stage: {
        type: 'choice',
        instructions:
          'Recommend the CRM pipeline opportunity stage based on `inbound_reply`.',
        criteria: {
          in_discussion: 'Active back-and-forth, interest confirmed, or intro call/meeting requested.',
          proposal_pilot: 'Prospect explicitly asked for a proposal, SOW, pricing quote, or 50-sample pilot.',
          contacted: 'Out-of-office, neutral acknowledgment, or mild deferral that stays in contacted.',
          lost: 'Hard rejection, unsubscribe request, or explicit statement they will never use this service.',
        },
      },
      needs_urgent_reply: {
        type: 'noul',
        instructions:
          'Does `inbound_reply` require a fast same-day response from the ACES sales rep?',
        criteria: {
          true_description: 'Prospect asked a direct question, requested times/pricing/pilot, or expressed active interest.',
          false_description: 'Out-of-office, hard rejection, bounce, or low-priority deferral.',
        },
      },
    },
  });

  const answers = decisionRes.answers || {};
  const statusAns = answers.reply_status;
  const validStatuses: ReplyStatus[] = [
    'meeting_booked',
    'positive',
    'neutral',
    'objection',
    'no_response',
  ];
  const replyStatus: ReplyStatus =
    statusAns?.type === 'choice' && validStatuses.includes(statusAns.choice as ReplyStatus)
      ? (statusAns.choice as ReplyStatus)
      : 'neutral';
  const statusProbs: Record<string, number> =
    statusAns?.type === 'choice' && statusAns.probabilities ? statusAns.probabilities : {};
  const statusConfidence = statusAns?.type === 'choice' ? clampProb(statusAns.confidence) : 0;

  const stageAns = answers.recommended_stage;
  const validStages: OpportunityStage[] = ['in_discussion', 'proposal_pilot', 'contacted', 'lost'];
  const recommendedStage: OpportunityStage =
    stageAns?.type === 'choice' && validStages.includes(stageAns.choice as OpportunityStage)
      ? (stageAns.choice as OpportunityStage)
      : 'in_discussion';
  const stageProbs: Record<string, number> =
    stageAns?.type === 'choice' && stageAns.probabilities ? stageAns.probabilities : {};
  const stageConfidence = stageAns?.type === 'choice' ? clampProb(stageAns.confidence) : 0;

  const urgentAns = answers.needs_urgent_reply;
  const urgentProb = urgentAns?.type === 'noul' ? clampProb(urgentAns.noul) : 0.5;
  const urgentConf = urgentAns?.type === 'noul' ? clampProb(urgentAns.confidence) : 0.5;

  // Step 2: Draft tailored Gmail follow-up via Interactions API (gemini-4-hydrogen)
  const draftPrompt = `You are a senior B2B sales strategist for ACES Intelligence (acesintelligence.xyz).
A prospect replied to our outreach. Based on the calibrated classification below, write a crisp, zero-fluff follow-up email reply ready to paste into Gmail.

ACCOUNT CONTEXT:
${buildCompactAccountDossier(params.ctx)}

INBOUND PROSPECT REPLY:
"""
${params.replyText.trim()}
"""

CALIBRATED CLASSIFICATION:
- Reply Status: ${replyStatus} (confidence ${Math.round(statusConfidence * 100)}%)
- Recommended Stage: ${recommendedStage}
- Urgent Same-Day Reply: ${urgentProb >= 0.55 ? 'Yes' : 'No'}
- Original Subject: ${params.originalSubject || `${params.ctx.company.name} × ACES Intelligence`}
- Sender: ${params.senderName}, ACES Intelligence

RULES:
- MANDATORY SALUTATION: Always open with "Hi ${teamLabel}," — NEVER greet an individual person by name.
- Keep body concise (60–120 words), directly answer their question/objection, and include one low-friction CTA.
- If they objected on timing/budget, respond graciously and propose a lightweight future check-in or small 50-sample benchmark later.

Return ONLY valid JSON:
{
  "summary": "1-sentence summary of what the prospect said and how to respond",
  "suggested_next_action": "Concrete next CRM action (e.g. 'Send 50-sample rubric scope & propose 2 call slots')",
  "suggested_next_action_days": 1,
  "subject": "Re: ...",
  "body": "Full ready-to-send Gmail reply opening with Hi ${teamLabel},",
  "pitch_summary": "1-sentence summary for CRM outreach log"
}`;

  const draftInteraction = await genClient.interactions.create({
    model: resolvedModel,
    input: draftPrompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          suggested_next_action: { type: 'string' },
          suggested_next_action_days: { type: 'integer' },
          subject: { type: 'string' },
          body: { type: 'string' },
          pitch_summary: { type: 'string' },
        },
        required: [
          'summary',
          'suggested_next_action',
          'suggested_next_action_days',
          'subject',
          'body',
          'pitch_summary',
        ],
      },
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = extractJsonBlock<{
    summary?: string;
    suggested_next_action?: string;
    suggested_next_action_days?: number;
    subject?: string;
    body?: string;
    pitch_summary?: string;
  }>(draftInteraction.output_text || '{}');

  const baseSubject = params.originalSubject?.trim() || `${params.ctx.company.name} × ACES Intelligence`;
  const defaultReSubject = /^re:/i.test(baseSubject) ? baseSubject : `Re: ${baseSubject}`;

  return {
    decision_model: GEMINI_DECISION_MODEL,
    draft_model: resolvedModel,
    classified_at: new Date().toISOString(),
    reply_status: replyStatus,
    reply_status_confidence: statusConfidence,
    reply_status_probabilities: statusProbs,
    recommended_stage: recommendedStage,
    stage_confidence: stageConfidence,
    stage_probabilities: stageProbs,
    needs_urgent_reply: {
      probability: urgentProb,
      confidence: urgentConf,
      recommended: urgentProb >= 0.55,
    },
    summary: parsed.summary?.trim() || `Classified as ${replyStatus}.`,
    suggested_next_action:
      parsed.suggested_next_action?.trim() || `Follow up on ${replyStatus} reply`,
    suggested_next_action_days:
      typeof parsed.suggested_next_action_days === 'number' &&
      Number.isFinite(parsed.suggested_next_action_days)
        ? Math.max(0, Math.min(90, Math.round(parsed.suggested_next_action_days)))
        : urgentProb >= 0.55
          ? 1
          : 5,
    draft_reply: {
      subject: parsed.subject?.trim() || defaultReSubject,
      body: formatEmailBody(
        ensureTeamGreeting(parsed.body?.trim() || '', params.ctx.company.name, 'email'),
        {
          companyName: params.ctx.company.name,
          channel: 'email',
          senderName: params.senderName,
        }
      ),
      pitch_summary:
        parsed.pitch_summary?.trim() ||
        `Replied to ${params.ctx.company.name} (${replyStatus}).`,
    },
    usage: {
      decision_input_tokens: decisionRes.usage?.total_input_tokens ?? 0,
      decision_output_tokens: decisionRes.usage?.total_output_tokens ?? 0,
    },
  };
}

// ============================================================================
// TOOL 5: Multi-Touch Follow-Up Sequences (Day 1 → Day 3 → Day 7 → Day 14)
// ============================================================================
export async function generateFollowUpSequenceWithGemini(
  apiKey: string,
  model: string,
  params: {
    ctx: CompanyCrmContext;
    serviceLine: ServiceLine;
    senderName: string;
    extraInstructions?: string;
  }
): Promise<{ touches: FollowUpTouch[]; model: string }> {
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
  const teamLabel = formatTeamLabel(params.ctx.company.name);
  const serviceLabel = SERVICE_LINE_MAP[params.serviceLine]?.label || params.serviceLine;

  const prompt = `Create a crisp 4-touch B2B email follow-up cadence (Day 1, Day 3, Day 7, Day 14) for ACES Intelligence (acesintelligence.xyz) targeting "${params.ctx.company.name}".

ACCOUNT CONTEXT:
${buildCompactAccountDossier(params.ctx)}

TARGET SERVICE LINE: ${serviceLabel}
SENDER: ${params.senderName}, ACES Intelligence
${params.extraInstructions?.trim() ? `EXTRA INSTRUCTIONS: ${params.extraInstructions.trim()}` : ''}

CADENCE STRUCTURE:
- Touch 1 (Day 1 — Initial Pitch): 90–120 words, hook on buying signal + concrete ACES capability + low-friction CTA.
- Touch 2 (Day 3 — Soft Bump): 45–65 words, concise reply-style bump adding one sharp proof point or turnaround SLA.
- Touch 3 (Day 7 — Pilot Case Study / Value-Add): 75–105 words, concrete 50-sample calibration pilot framing + rubric QA angle.
- Touch 4 (Day 14 — Polite Breakup): 40–60 words, respectful close-the-loop note leaving the door open.

MANDATORY RULES:
- EVERY single email body MUST open by addressing the company as a team ("Hi ${teamLabel},") — NEVER address an individual person by name.
- Zero buzzwords ("synergy", "revolutionary", "delve", "I hope this email finds you well").

Return ONLY valid JSON:
{
  "touches": [
    {
      "step": 1,
      "day_offset": 1,
      "label": "Day 1 · Initial Pitch",
      "angle": "Buying-signal hook & ACES capability fit",
      "subject": "Crisp subject (<55 chars)",
      "body": "Full email body starting with Hi ${teamLabel},",
      "pitch_summary": "1-sentence CRM log summary"
    }
  ]
}`;

  const interaction = await ai.interactions.create({
    model: resolvedModel,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          touches: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                step: { type: 'integer' },
                day_offset: { type: 'integer' },
                label: { type: 'string' },
                angle: { type: 'string' },
                subject: { type: 'string' },
                body: { type: 'string' },
                pitch_summary: { type: 'string' },
              },
              required: ['step', 'day_offset', 'label', 'angle', 'subject', 'body', 'pitch_summary'],
            },
          },
        },
        required: ['touches'],
      },
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = extractJsonBlock<{ touches?: Array<Partial<FollowUpTouch>> }>(
    interaction.output_text || '{}'
  );
  const defaultOffsets = [1, 3, 7, 14];
  const defaultLabels = [
    'Day 1 · Initial Pitch',
    'Day 3 · Soft Bump',
    'Day 7 · Pilot Value-Add',
    'Day 14 · Polite Breakup',
  ];

  const rawTouches = Array.isArray(parsed.touches) ? parsed.touches.slice(0, 4) : [];
  const touches: FollowUpTouch[] = defaultOffsets.map((dayOffset, idx) => {
    const t = rawTouches[idx];
    return {
      step: idx + 1,
      day_offset: typeof t?.day_offset === 'number' && t.day_offset > 0 ? t.day_offset : dayOffset,
      label: t?.label?.trim() || defaultLabels[idx],
      angle: t?.angle?.trim() || defaultLabels[idx],
      subject: t?.subject?.trim() || `${params.ctx.company.name} × ACES Intelligence`,
      body: formatEmailBody(
        t?.body?.trim() ||
          `Hi ${teamLabel},\n\nFollowing up on our note regarding ${serviceLabel}.\n\nHappy to share a quick 50-sample calibration pilot outline whenever helpful.`,
        {
          companyName: params.ctx.company.name,
          channel: 'email',
          senderName: params.senderName,
        }
      ),
      pitch_summary:
        t?.pitch_summary?.trim() ||
        `Touch ${idx + 1} (${defaultLabels[idx]}) for ${params.ctx.company.name}`,
      sent_at: null,
    };
  });

  return { touches, model: resolvedModel };
}

// ============================================================================
// TOOL 6: Stale Deal Rescue & One-Click Bump (gemini-4-hydrogen)
// ============================================================================
export async function generateStaleDealRescueWithGemini(
  apiKey: string,
  model: string,
  params: {
    ctx: CompanyCrmContext;
    opportunity: Opportunity;
    daysStale: number;
    senderName: string;
  }
): Promise<StaleDealRescueDraft> {
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
  const teamLabel = formatTeamLabel(params.ctx.company.name);
  const lastLog = params.ctx.outreachLogs[0];

  const prompt = `You are a B2B sales deal-rescue specialist for ACES Intelligence (acesintelligence.xyz).
An active opportunity has stalled in "${params.opportunity.stage}" for ${params.daysStale} days.
Write a crisp, high-reply-rate re-engagement bump email referencing the last interaction (without sounding pushy or generic).

ACCOUNT CONTEXT:
${buildCompactAccountDossier(params.ctx)}

STALE OPPORTUNITY:
- Title: ${params.opportunity.title}
- Stage: ${params.opportunity.stage} (${params.daysStale} days since stage entry)
- Service Line: ${SERVICE_LINE_MAP[params.opportunity.service_line]?.label || params.opportunity.service_line}
- Last Logged Outreach: ${lastLog ? `[${lastLog.sent_at.slice(0, 10)}] ${lastLog.channel} — ${lastLog.subject || '(no subject)'}: ${lastLog.pitch_summary}` : 'None logged yet'}
- Sender: ${params.senderName}, ACES Intelligence

RULES:
- MANDATORY SALUTATION: Always open with "Hi ${teamLabel}," — NEVER address an individual person by name.
- FORMATTING: Use real blank-line paragraph breaks (\\n\\n) between the greeting, short 1–2 sentence paragraphs, and closing. Never write a single wall of text.
- 55–95 words, crisp subject line (<55 chars), reference prior context naturally, and offer an easy micro-step (e.g. a 50-sample calibration benchmark or quick 10-min alignment check).

Return ONLY valid JSON:
{
  "subject": "Short re-engagement subject",
  "body": "Full Gmail-ready re-engagement email opening with Hi ${teamLabel}, with blank-line paragraph breaks (\\n\\n)",
  "pitch_summary": "1-sentence summary for CRM outreach log",
  "suggested_next_action": "Concrete next follow-up action",
  "suggested_next_action_days": 3
}`;

  const interaction = await ai.interactions.create({
    model: resolvedModel,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          subject: { type: 'string' },
          body: { type: 'string' },
          pitch_summary: { type: 'string' },
          suggested_next_action: { type: 'string' },
          suggested_next_action_days: { type: 'integer' },
        },
        required: [
          'subject',
          'body',
          'pitch_summary',
          'suggested_next_action',
          'suggested_next_action_days',
        ],
      },
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = extractJsonBlock<Partial<StaleDealRescueDraft>>(interaction.output_text || '{}');

  return {
    model: resolvedModel,
    subject:
      parsed.subject?.trim() ||
      (lastLog?.subject
        ? /^re:/i.test(lastLog.subject)
          ? lastLog.subject
          : `Re: ${lastLog.subject}`
        : `Quick check-in — ${params.ctx.company.name} × ACES`),
    body: formatEmailBody(parsed.body?.trim() || '', {
      companyName: params.ctx.company.name,
      channel: 'email',
      senderName: params.senderName,
    }),
    pitch_summary:
      parsed.pitch_summary?.trim() ||
      `Sent stale-deal re-engagement bump for ${params.opportunity.title}.`,
    suggested_next_action:
      parsed.suggested_next_action?.trim() || 'Check for reply on re-engagement bump',
    suggested_next_action_days:
      typeof parsed.suggested_next_action_days === 'number' &&
      Number.isFinite(parsed.suggested_next_action_days)
        ? Math.max(1, Math.min(30, Math.round(parsed.suggested_next_action_days)))
        : 3,
  };
}

// ============================================================================
// TOOL 9 (My Work): Pre-Flight Fit Check & Offer Research
// Fast live Google Search (gemini-4-hydrogen) + Calibrated Go/Skip Gate (gemini-decision-1)
// ============================================================================
function extractInteractionCitations(
  interaction: unknown
): Array<{ title: string; url: string }> {
  const seen = new Set<string>();
  const citations: Array<{ title: string; url: string }> = [];
  const resp = interaction as {
    steps?: Array<{
      type?: string;
      content?: Array<{
        annotations?: Array<{ type?: string; title?: string; url?: string }>;
      }>;
    }>;
  };
  for (const step of resp?.steps || []) {
    if (step?.type !== 'model_output') continue;
    for (const part of step.content || []) {
      for (const ann of part.annotations || []) {
        if (ann?.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
          seen.add(ann.url);
          citations.push({ title: ann.title || ann.url, url: ann.url });
        }
      }
    }
  }
  return citations.slice(0, 5);
}

export async function runOfferFitCheckWithGemini(
  apiKey: string,
  model: string,
  ctx: CompanyCrmContext
): Promise<CompanyOfferFitCheck> {
  const cleanKey = apiKey.trim();
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
  const genClient = new GoogleGenAI({ apiKey: cleanKey });
  const decisionClient = new GoogleGenAI({ apiKey: cleanKey, apiVersion: 'v1beta' });

  const dossier = buildCompactAccountDossier(ctx);
  const researchPrompt = `You are a brutally honest B2B pre-sales qualification researcher for ACES Intelligence (acesintelligence.xyz).
Your #1 job is to PREVENT the sales rep from wasting time approaching companies that ACES Intelligence CANNOT concretely help.

ACES Intelligence ONLY offers these 4 concrete service lines:
1. "annotation_data": Multimodal AI data annotation & collection (speech/audio, Tagalog & Southeast Asia multilingual, video, egocentric robotics capture, audio/music QA, SFT datasets).
2. "model_evaluation": Human-in-the-loop model evaluation, RLHF, VLM/LLM reasoning benchmarks, rubric co-design, and domain-expert review (medical/PT, legal, finance, engineering, education).
3. "business_systems": Custom internal web business systems, QA dashboards, CRM/ops tooling, and workflow automation.
4. "ai_agents": Custom AI agents / digital employees for inbox triage, research, reporting, and follow-up automation.

Research "${ctx.company.name}" (${ctx.company.website || ctx.company.domain || 'website unknown'}) using Google Search and the CRM context below.
STRICT HONESTY RULES:
- Do NOT stretch, flatter, or fabricate a need.
- If "${ctx.company.name}" is a direct competitor (another data-labeling vendor), an inactive/unrelated business, or has NO realistic, concrete need for any of ACES's 4 services, be direct and explain why we should SKIP them.
- If there IS a genuine need, pinpoint what they specifically need right now and the exact concrete pilot or service ACES can offer.

CRM CONTEXT:
${dossier}

Return ONLY valid JSON:
{
  "company_summary": "1-2 factual sentences describing what this company actually builds or does right now.",
  "honest_assessment": "2 direct sentences answering whether ACES truly has something concrete and valuable to offer them — or why we should skip.",
  "what_they_need": ["2-3 concrete current operational, data, evaluation, or AI needs found in live research or CRM"],
  "what_we_can_offer": ["2-3 specific ACES deliverables matched to those needs — or an empty array [] if ACES has no credible offer"],
  "recommended_pilot_offer": "One crisp, concrete pilot/offer sentence (e.g. '50-sample domain eval calibration pilot in 5 days') — or empty string if no credible offer",
  "why_not_to_approach": "If weak fit, competitor, or no clear ACES angle, state clearly why not to approach; else empty string"
}`;

  let researchText = '';
  let citations: Array<{ title: string; url: string }> = [];
  let grounded = false;

  try {
    const groundedInteraction = await genClient.interactions.create({
      model: resolvedModel,
      input: researchPrompt,
      tools: [{ type: 'google_search' }],
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    researchText = groundedInteraction.output_text || '';
    citations = extractInteractionCitations(groundedInteraction);
    grounded = true;
  } catch {
    const fallbackInteraction = await genClient.interactions.create({
      model: resolvedModel,
      input: researchPrompt,
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    researchText = fallbackInteraction.output_text || '';
    grounded = false;
  }

  let researchParsed: {
    company_summary?: string;
    honest_assessment?: string;
    what_they_need?: string[];
    what_we_can_offer?: string[];
    recommended_pilot_offer?: string;
    why_not_to_approach?: string;
  } = {};

  try {
    researchParsed = extractJsonBlock(researchText);
  } catch {
    researchParsed = {
      company_summary: researchText.slice(0, 320),
      honest_assessment: researchText.slice(0, 400),
    };
  }

  // Pass 2: Calibrated Go / Review / Skip Gate via Decisions API (gemini-decision-1, 0 output tokens)
  const decisionInput = JSON.stringify(
    {
      company: {
        name: ctx.company.name,
        website: ctx.company.website,
        industry: ctx.company.industry,
        buying_signal: ctx.company.buying_signal,
      },
      live_research: researchParsed,
    },
    null,
    2
  );

  const decisionRes = await decisionClient.decisions.create({
    model: GEMINI_DECISION_MODEL,
    input: decisionInput,
    questions: {
      can_aces_help: {
        type: 'noul',
        instructions:
          'Based on `company` and `live_research`, does ACES Intelligence (multimodal data annotation, domain-expert model evaluation/RLHF, internal business web systems, or custom AI agents) have a concrete, credible, high-value service to offer this company right now?',
        criteria: {
          true_description:
            'There is clear, specific evidence of a real need that directly matches one of ACES Intelligence’s 4 service lines and the company is not a direct data-annotation competitor.',
          false_description:
            'The need is vague/speculative, the company is a direct competitor, or ACES has no strong differentiated offer for them.',
        },
      },
      approach_verdict: {
        type: 'choice',
        instructions:
          'Should the ACES Intelligence rep approach this company, review further first, or skip them to avoid wasting outreach?',
        criteria: {
          approach:
            'Strong, specific need matching an ACES service line with a clear pilot or workflow offer ready to pitch now.',
          review:
            'Possible angle exists, but evidence is incomplete or uncertain — rep should verify before investing effort.',
          skip:
            'Do not approach: weak fit, no concrete ACES offer, direct competitor, or irrelevant business model.',
        },
      },
      best_service_line: {
        type: 'choice',
        instructions:
          'Which single ACES Intelligence service line is the strongest concrete offer for this company, or pick "none" if ACES has no credible fit?',
        criteria: {
          annotation_data:
            'Multimodal data annotation & collection (speech, Tagalog/SEA multilingual, video, robotics capture, audio QA, SFT datasets).',
          model_evaluation:
            'Human model evaluation, RLHF, VLM/LLM reasoning benchmarks, rubric co-design, or domain-expert review.',
          business_systems:
            'Custom internal web applications, QA dashboards, CRM/ops tooling, or workflow automation.',
          ai_agents:
            'Custom AI agents / digital employees for inbox triage, research, reporting, or ops automation.',
          none: 'No strong, concrete ACES service line matches what this company actually needs.',
        },
      },
    },
  });

  const answers = decisionRes.answers || {};
  const helpAns = answers.can_aces_help;
  const canHelpProb = helpAns?.type === 'noul' ? clampProb(helpAns.noul) : 0.5;

  const verdictAns = answers.approach_verdict;
  const rawVerdict: FitCheckVerdict =
    verdictAns?.type === 'choice' &&
    (verdictAns.choice === 'approach' ||
      verdictAns.choice === 'review' ||
      verdictAns.choice === 'skip')
      ? verdictAns.choice
      : 'review';
  const verdictConfidence = verdictAns?.type === 'choice' ? clampProb(verdictAns.confidence) : 0;

  const serviceAns = answers.best_service_line;
  const validLines: Array<ServiceLine | 'none'> = [
    'annotation_data',
    'model_evaluation',
    'business_systems',
    'ai_agents',
    'none',
  ];
  const recommendedServiceLine: ServiceLine | 'none' =
    serviceAns?.type === 'choice' && validLines.includes(serviceAns.choice as ServiceLine | 'none')
      ? (serviceAns.choice as ServiceLine | 'none')
      : 'none';
  const serviceLineConfidence =
    serviceAns?.type === 'choice' ? clampProb(serviceAns.confidence) : 0;

  const whatWeCanOffer = Array.isArray(researchParsed.what_we_can_offer)
    ? researchParsed.what_we_can_offer.map((x) => String(x).trim()).filter(Boolean).slice(0, 4)
    : [];

  // Strict code-level safety gate: protect rep from pitching weak/empty-offer companies
  let verdict: FitCheckVerdict = rawVerdict;
  if (
    canHelpProb < 0.48 ||
    recommendedServiceLine === 'none' ||
    rawVerdict === 'skip' ||
    whatWeCanOffer.length === 0
  ) {
    verdict = 'skip';
  } else if (canHelpProb >= 0.7 && rawVerdict === 'approach') {
    verdict = 'approach';
  } else {
    verdict = 'review';
  }

  const verdictHeadline =
    verdict === 'approach'
      ? `Approach — Strong ACES Fit (${Math.round(canHelpProb * 100)}%)`
      : verdict === 'skip'
        ? `Skip — Do Not Approach (${Math.round(canHelpProb * 100)}% fit)`
        : `Review First — Uncertain Fit (${Math.round(canHelpProb * 100)}%)`;

  return {
    model: resolvedModel,
    decision_model: GEMINI_DECISION_MODEL,
    checked_at: new Date().toISOString(),
    verdict,
    can_aces_help_probability: canHelpProb,
    verdict_confidence: verdictConfidence,
    recommended_service_line: recommendedServiceLine,
    service_line_confidence: serviceLineConfidence,
    verdict_headline: verdictHeadline,
    honest_assessment:
      researchParsed.honest_assessment?.trim() ||
      (verdict === 'skip'
        ? 'No strong, concrete ACES Intelligence offer was found for this company.'
        : 'Potential ACES service alignment identified — review details below.'),
    company_summary:
      researchParsed.company_summary?.trim() ||
      `${ctx.company.name} (${ctx.company.industry || 'company'}).`,
    what_they_need: Array.isArray(researchParsed.what_they_need)
      ? researchParsed.what_they_need.map((x) => String(x).trim()).filter(Boolean).slice(0, 4)
      : [],
    what_we_can_offer: whatWeCanOffer,
    recommended_pilot_offer: researchParsed.recommended_pilot_offer?.trim() || '',
    why_not_to_approach:
      researchParsed.why_not_to_approach?.trim() ||
      (verdict === 'skip'
        ? 'Calibrated fit check indicates ACES does not have a strong, concrete offer for this company right now.'
        : ''),
    citations,
    grounded,
    usage: {
      decision_input_tokens: decisionRes.usage?.total_input_tokens ?? 0,
      decision_output_tokens: decisionRes.usage?.total_output_tokens ?? 0,
    },
  };
}

// ============================================================================
// TOOL 10: AI Contact Email, Contact Form & Outreach Options Finder
// Live Google Search (gemini-4-hydrogen) via GA Interactions API
// ============================================================================
export async function findCompanyContactsWithGemini(
  apiKey: string,
  model: string,
  params: {
    company: Company;
    existingContacts: Contact[];
    targetPerson?: string;
  }
): Promise<CompanyContactSearchResult> {
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
  const { company, existingContacts, targetPerson } = params;

  const existingSummary =
    existingContacts.length > 0
      ? existingContacts
          .map(
            (c) =>
              `- ${c.full_name}${c.role ? ` (${c.role})` : ''}: email=${c.email || 'MISSING'}, linkedin=${c.linkedin_url || 'none'}`
          )
          .join('\n')
      : 'None recorded yet';

  const targetBlock = targetPerson
    ? `\nPRIORITY TARGET PERSON: Search specifically for publicly available work email, LinkedIn profile, or outreach channel for "${targetPerson}" at "${company.name}", in addition to the company's official contact emails & contact form.`
    : '';

  const prompt = `You are a B2B sales contact researcher for ACES Intelligence (acesintelligence.xyz).
Use Google Search to find REAL, PUBLICLY AVAILABLE ways to contact "${company.name}".

COMPANY RECORD:
- Name: ${company.name}
- Website: ${company.website || 'unknown'}
- Domain: ${company.domain || 'unknown'}
- Industry: ${company.industry || 'unknown'}
- Region: ${company.region || 'unknown'}
- Existing CRM Contacts:
${existingSummary}${targetBlock}

WHAT TO SEARCH FOR:
1. Official public email addresses on ${company.domain || company.name}'s website, press kit, docs, careers, blog, or partner pages (e.g. partnerships@, hello@, contact@, sales@, founders@, info@, ai@, press@, or publicly published executive/founder emails).
2. Official Contact Form / Inquiry / Demo / Partner / Vendor application URLs (e.g. https://${company.domain || 'company.com'}/contact, /contact-us, /demo, Typeform/HubSpot inquiry pages).
3. Key decision-makers (Founders, CEO, CTO, Head of AI/ML/Data, Partnerships) and alternative outreach options (verified LinkedIn company/person URLs, X/Twitter handles, WhatsApp/phone if public, vendor/partner portals).

STRICT ACCURACY RULES:
- NEVER fabricate or guess a private personal email address and mark it verified.
- Only include emails actually found publicly in search results or official company pages. If you only find a standard company inbox pattern (like hello@domain or contact@domain) without direct confirmation on a page, label its confidence as "likely_pattern" — otherwise use "verified" (explicitly found on a page for a person/team) or "general_inbox" (official public company inbox found on site).
- Only include real URLs returned by search or on the company's actual website. Do NOT invent broken URLs.
- Deduplicate all results and keep each list concise (max 5 emails, max 4 contact forms, max 6 outreach options).

Return ONLY valid JSON:
{
  "emails": [
    {
      "email": "partnerships@example.com",
      "label": "Partnerships / B2B Inquiries",
      "person_name": "Optional person name or team inbox name",
      "role": "Optional role or inbox purpose",
      "confidence": "verified",
      "source_url": "https://example.com/contact"
    }
  ],
  "contact_forms": [
    {
      "url": "https://example.com/contact",
      "label": "Official Contact Form",
      "notes": "General & enterprise partnership inquiry form"
    }
  ],
  "outreach_options": [
    {
      "channel": "linkedin",
      "label": "LinkedIn · Jane Doe (Head of AI)",
      "value": "https://www.linkedin.com/in/janedoe",
      "person_name": "Jane Doe",
      "role": "Head of AI",
      "notes": "Active decision-maker for data & evaluation"
    }
  ],
  "recommended_route": "1 crisp sentence recommending the best way to reach ${company.name} right now."
}`;

  let rawText = '';
  let citations: Array<{ title: string; url: string }> = [];
  let grounded = false;

  try {
    const groundedInteraction = await ai.interactions.create({
      model: resolvedModel,
      input: prompt,
      tools: [{ type: 'google_search' }],
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    rawText = groundedInteraction.output_text || '';
    citations = extractInteractionCitations(groundedInteraction);
    grounded = true;
  } catch {
    const fallbackInteraction = await ai.interactions.create({
      model: resolvedModel,
      input: prompt,
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    rawText = fallbackInteraction.output_text || '';
    grounded = false;
  }

  let parsed: {
    emails?: Array<Partial<FoundContactEmail>>;
    contact_forms?: Array<Partial<FoundContactForm>>;
    outreach_options?: Array<Partial<FoundOutreachOption>>;
    recommended_route?: string;
  } = {};

  try {
    parsed = extractJsonBlock(rawText);
  } catch {
    parsed = {};
  }

  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  const seenEmails = new Set<string>();
  const emails: FoundContactEmail[] = [];
  for (const item of Array.isArray(parsed.emails) ? parsed.emails : []) {
    const em = String(item?.email || '').trim().toLowerCase();
    if (!em || !emailRegex.test(em) || seenEmails.has(em)) continue;
    seenEmails.add(em);
    const conf =
      item?.confidence === 'verified' ||
      item?.confidence === 'general_inbox' ||
      item?.confidence === 'likely_pattern'
        ? item.confidence
        : 'general_inbox';
    emails.push({
      email: em,
      label: String(item?.label || 'Company Contact').trim(),
      person_name: item?.person_name ? String(item.person_name).trim() : undefined,
      role: item?.role ? String(item.role).trim() : undefined,
      confidence: conf,
      source_url:
        item?.source_url && /^https?:\/\//i.test(String(item.source_url).trim())
          ? String(item.source_url).trim()
          : undefined,
    });
    if (emails.length >= 5) break;
  }

  const seenForms = new Set<string>();
  const contact_forms: FoundContactForm[] = [];
  for (const item of Array.isArray(parsed.contact_forms) ? parsed.contact_forms : []) {
    const url = String(item?.url || '').trim();
    if (!url || !/^https?:\/\//i.test(url) || seenForms.has(url.toLowerCase())) continue;
    seenForms.add(url.toLowerCase());
    contact_forms.push({
      url,
      label: String(item?.label || 'Contact Form').trim(),
      notes: item?.notes ? String(item.notes).trim() : undefined,
    });
    if (contact_forms.length >= 4) break;
  }

  const validChannels = new Set<FoundOutreachOption['channel']>([
    'linkedin',
    'whatsapp',
    'phone',
    'vendor_application',
    'social',
    'website',
  ]);
  const seenOptions = new Set<string>();
  const outreach_options: FoundOutreachOption[] = [];
  for (const item of Array.isArray(parsed.outreach_options) ? parsed.outreach_options : []) {
    const value = String(item?.value || '').trim();
    if (!value || seenOptions.has(value.toLowerCase())) continue;
    seenOptions.add(value.toLowerCase());
    const channel = validChannels.has(item?.channel as FoundOutreachOption['channel'])
      ? (item.channel as FoundOutreachOption['channel'])
      : 'website';
    outreach_options.push({
      channel,
      label: String(item?.label || channel).trim(),
      value,
      person_name: item?.person_name ? String(item.person_name).trim() : undefined,
      role: item?.role ? String(item.role).trim() : undefined,
      notes: item?.notes ? String(item.notes).trim() : undefined,
    });
    if (outreach_options.length >= 6) break;
  }

  const recommended_route =
    parsed.recommended_route?.trim() ||
    (emails.length > 0
      ? `Email ${emails[0].email} directly using your Founder Pitch.`
      : contact_forms.length > 0
        ? `Submit your tailored pitch through their official contact form (${contact_forms[0].label}).`
        : outreach_options.length > 0
          ? `Reach out via ${outreach_options[0].label}.`
          : `Check ${company.website || company.name}'s official website or LinkedIn page for direct team contacts.`);

  return {
    company_name: company.name,
    emails,
    contact_forms,
    outreach_options,
    recommended_route,
    citations,
    grounded,
    model: resolvedModel,
  };
}
