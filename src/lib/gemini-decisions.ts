import { GoogleGenAI, type Decisions } from '@google/genai';
import type {
  Company,
  Contact,
  FitTier,
  LeadDecisionAttachmentInput,
  LeadDecisionScore,
  LeadDecisionServiceFitItem,
  LeadDecisionTriageVerdict,
  Opportunity,
  OutreachLog,
  ServiceLine,
} from './types';

export const GEMINI_DECISION_MODEL = 'gemini-decision-1';

const SERVICE_FIT_THRESHOLD = 0.55;
const IMMEDIATE_OUTREACH_THRESHOLD = 0.6;

const OUTREACH_READINESS_RUBRIC = [
  'Not ready: vague or missing buying signal and no clear ACES service fit or reachable decision-maker.',
  'Early research needed: some industry relevance, but missing concrete buying signal or direct contact path.',
  'Developing fit: plausible ACES need exists, worth light enrichment or exploratory outreach.',
  'Strong prospect: concrete buying signal and clear ACES service fit with at least one viable outreach path.',
  'Immediate priority: urgent verified buying signal (funding, active hiring, RFP, or positive engagement), clear pilot fit, and reachable decision-maker.',
];

export interface LeadScoringContext {
  company: Company;
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  attachment?: LeadDecisionAttachmentInput | null;
}

function daysSinceIsoDate(isoDate: string | undefined | null): number | null {
  if (!isoDate) return null;
  const parsed = Date.parse(isoDate);
  if (Number.isNaN(parsed)) return null;
  return Math.max(0, Math.floor((Date.now() - parsed) / 86_400_000));
}

function buildLeadContextPayload(ctx: LeadScoringContext) {
  const { company, contacts, opportunities, outreachLogs } = ctx;
  const verifiedEmails = contacts.filter((c) => Boolean(c.email?.trim())).length;
  const directSocialOrPhone = contacts.filter(
    (c) => Boolean(c.linkedin_url?.trim() || c.whatsapp?.trim() || c.phone?.trim())
  ).length;
  const positiveReplies = outreachLogs.filter(
    (l) => l.reply_status === 'positive' || l.reply_status === 'meeting_booked'
  ).length;
  const activeOpps = opportunities.filter((o) => o.stage !== 'won' && o.stage !== 'lost');

  return {
    company: {
      name: company.name,
      website: company.website || '',
      domain: company.domain || '',
      industry: company.industry || '',
      region: company.region || '',
      company_size: company.company_size || '',
      source: company.source || '',
      recent_funding: company.recent_funding || '',
      funding_date: company.funding_date || '',
      outreach_wave: company.outreach_wave || '',
      buying_signal: company.buying_signal || '',
      proposed_pitch: company.proposed_pitch || '',
      source_post_title: company.source_post_title || '',
      source_post_excerpt: company.source_post_excerpt || '',
      source_posted_at: company.source_posted_at || '',
      notes: company.notes ? company.notes.slice(0, 1200) : '',
    },
    computed_signals: {
      days_since_found: daysSinceIsoDate(company.date_found),
      contact_count: contacts.length,
      has_verified_email: verifiedEmails > 0,
      has_linkedin_or_whatsapp: directSocialOrPhone > 0,
      has_any_contact_channel: verifiedEmails > 0 || directSocialOrPhone > 0,
      active_opportunity_count: activeOpps.length,
      total_estimated_pipeline_usd: activeOpps.reduce((sum, o) => sum + (o.estimated_value || 0), 0),
      outreach_log_count: outreachLogs.length,
      positive_reply_count: positiveReplies,
    },
    decision_makers: contacts.slice(0, 6).map((c) => ({
      role: c.role || 'Unknown role',
      has_email: Boolean(c.email?.trim()),
      has_linkedin: Boolean(c.linkedin_url?.trim()),
      has_whatsapp: Boolean(c.whatsapp?.trim()),
      preferred_channel: c.preferred_channel,
    })),
    recent_outreach: outreachLogs.slice(0, 4).map((l) => ({
      channel: l.channel,
      reply_status: l.reply_status,
      replied: l.replied,
      pitch_summary: l.pitch_summary,
      outcome: l.outcome,
    })),
  };
}

function clampProb(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export async function scoreLeadWithGeminiDecisions(
  apiKey: string,
  ctx: LeadScoringContext
): Promise<LeadDecisionScore> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Gemini API key is not configured. Add it in Settings or GEMINI_API_KEY.');
  }

  // Decisions API requires v1beta on @google/genai >= 3.2.0
  const ai = new GoogleGenAI({
    apiKey: cleanKey,
    apiVersion: 'v1beta',
  });

  const payload = buildLeadContextPayload(ctx);
  const inputBlocks: Decisions.DecisionInputContent[] = [
    {
      type: 'text',
      text: `B2B Lead Record for ACES Intelligence (acesintelligence.xyz):\n${JSON.stringify(payload, null, 2)}`,
    },
  ];

  if (ctx.attachment) {
    if (ctx.attachment.mime_type === 'application/pdf') {
      inputBlocks.push({
        type: 'document',
        data: ctx.attachment.data_base64,
        mime_type: 'application/pdf',
        resolution: 'low',
      });
    } else {
      inputBlocks.push({
        type: 'image',
        data: ctx.attachment.data_base64,
        mime_type: ctx.attachment.mime_type,
        resolution: 'medium',
      });
    }
  }

  const response = await ai.decisions.create({
    model: GEMINI_DECISION_MODEL,
    input: inputBlocks,
    questions: {
      priority: {
        type: 'choice',
        instructions:
          'Assign the outreach queue priority tier for this lead for ACES Intelligence (a B2B provider of multimodal AI data annotation, domain-expert model evaluation/RLHF, internal business web systems, and custom AI agents). Use company.buying_signal, company.recent_funding, computed_signals, and any attached document or screenshot.',
        criteria: {
          P0: 'Top priority: strong verified buying signal or fresh funding, high alignment with ACES services, and actionable timing or reachable contact.',
          P1: 'Standard priority: clear relevance to at least one ACES service line with moderate buying signal or partial contact readiness.',
          P2: 'Exploratory priority: weak or speculative buying signal, early research needed, or unclear fit for ACES services.',
        },
      },
      fit_tier: {
        type: 'choice',
        instructions:
          'Classify the overall Ideal Customer Profile (ICP) fit tier of this company for ACES Intelligence services (data annotation, model evaluation/RLHF, business workflow systems, custom AI agents).',
        criteria: {
          high: 'Strong ICP match: directly builds AI models, multimodal datasets, robotics/speech/vision systems, or explicitly needs domain-expert evaluation, workflow tooling, or AI agents.',
          medium: 'Moderate ICP match: plausible need for ACES data, evaluation, internal tooling, or AI agent services, but scope or urgency is less explicit.',
          exploratory: 'Exploratory or weak ICP match: limited evidence of current need for ACES services or outside core target verticals.',
        },
      },
      outreach_readiness: {
        type: 'score',
        instructions:
          'Rate how ready this lead is for an ACES Intelligence sales representative to send targeted B2B outreach right now, considering buying signal strength, service-fit clarity, and computed_signals.has_any_contact_channel.',
        criteria: OUTREACH_READINESS_RUBRIC,
      },
      worth_immediate_outreach: {
        type: 'noul',
        instructions:
          'Should an ACES Intelligence rep prioritize contacting or following up with this company this week?',
        criteria: {
          true_description:
            'There is a credible buying signal or relevant AI/workflow need and enough context to send a tailored pitch now.',
          false_description:
            'The lead lacks a clear buying signal, is a poor fit, or needs further research before outreach.',
        },
      },
      fit_annotation_data: {
        type: 'noul',
        instructions:
          'Is this company a strong fit for ACES Intelligence "Annotation & Data Collection" (multimodal speech, Tagalog/SEA multilingual, video, egocentric robotics capture, audio/music QA, or SFT datasets)?',
        criteria: {
          true_description:
            'Company trains, fine-tunes, or ships AI/ML models requiring labeled multimodal, speech, multilingual, video, robotics, or domain datasets.',
          false_description:
            'No meaningful indication that the company needs training data annotation or data collection.',
        },
      },
      fit_model_evaluation: {
        type: 'noul',
        instructions:
          'Is this company a strong fit for ACES Intelligence "Model Evaluation" (RLHF, VLM/LLM reasoning benchmarks, rubric co-design, and domain-expert evaluation in medical, legal, finance, engineering, or education)?',
        criteria: {
          true_description:
            'Company develops or deploys foundation models, domain AI assistants, or high-stakes AI products that benefit from human rubric evaluation or RLHF.',
          false_description:
            'No meaningful indication that the company needs human model evaluation or RLHF.',
        },
      },
      fit_business_systems: {
        type: 'noul',
        instructions:
          'Is this company a strong fit for ACES Intelligence "Business Systems" (internal business web applications, workflow tooling, QA dashboards, CRM/ops tooling, or operational automation)?',
        criteria: {
          true_description:
            'Company signals operational bottlenecks, manual workflows, internal tooling needs, or custom web dashboard/CRM requirements.',
          false_description:
            'No meaningful indication that the company needs custom internal business systems or workflow tooling.',
        },
      },
      fit_ai_agents: {
        type: 'noul',
        instructions:
          'Is this company a strong fit for ACES Intelligence "AI Agents" (custom autonomous AI agents or digital employees for inbox triage, research, reporting, customer ops, or follow-ups)?',
        criteria: {
          true_description:
            'Company is adopting or would directly benefit from custom AI agents to automate repetitive knowledge work, triage, or research workflows.',
          false_description:
            'No meaningful indication that the company needs custom AI agents.',
        },
      },
    },
  });

  const answers = response.answers || {};

  // 1) Priority (choice)
  const priorityAns = answers.priority;
  const priorityChoice: 'P0' | 'P1' | 'P2' =
    priorityAns?.type === 'choice' &&
    (priorityAns.choice === 'P0' || priorityAns.choice === 'P1' || priorityAns.choice === 'P2')
      ? priorityAns.choice
      : 'P1';
  const priorityProbs: Record<'P0' | 'P1' | 'P2', number> = {
    P0: priorityAns?.type === 'choice' ? clampProb(priorityAns.probabilities?.P0) : 0,
    P1: priorityAns?.type === 'choice' ? clampProb(priorityAns.probabilities?.P1) : 1,
    P2: priorityAns?.type === 'choice' ? clampProb(priorityAns.probabilities?.P2) : 0,
  };
  const priorityConfidence =
    priorityAns?.type === 'choice' ? clampProb(priorityAns.confidence) : 0;

  // 2) Fit Tier (choice)
  const fitAns = answers.fit_tier;
  const fitChoice: FitTier =
    fitAns?.type === 'choice' &&
    (fitAns.choice === 'high' || fitAns.choice === 'medium' || fitAns.choice === 'exploratory')
      ? fitAns.choice
      : 'medium';
  const fitProbs: Record<FitTier, number> = {
    high: fitAns?.type === 'choice' ? clampProb(fitAns.probabilities?.high) : 0,
    medium: fitAns?.type === 'choice' ? clampProb(fitAns.probabilities?.medium) : 1,
    exploratory: fitAns?.type === 'choice' ? clampProb(fitAns.probabilities?.exploratory) : 0,
  };
  const fitConfidence = fitAns?.type === 'choice' ? clampProb(fitAns.confidence) : 0;

  // 3) Outreach Readiness (score: 0..4)
  const readinessAns = answers.outreach_readiness;
  const maxLevel = OUTREACH_READINESS_RUBRIC.length - 1;
  const expectedLevel =
    readinessAns?.type === 'score' && Number.isFinite(readinessAns.score)
      ? Math.max(0, Math.min(maxLevel, readinessAns.score))
      : 2;
  const readinessProbs =
    readinessAns?.type === 'score' && readinessAns.probabilities ? readinessAns.probabilities : {};
  const readinessLegend =
    readinessAns?.type === 'score' && readinessAns.legend
      ? readinessAns.legend
      : Object.fromEntries(OUTREACH_READINESS_RUBRIC.map((desc, idx) => [String(idx), desc]));
  const topLevelKey = Object.entries(readinessProbs).sort((a, b) => b[1] - a[1])[0]?.[0] ?? String(Math.round(expectedLevel));
  const topLevel = Number(topLevelKey);
  const normalizedScore = Math.round((expectedLevel / maxLevel) * 100);
  const readinessConfidence =
    readinessAns?.type === 'score' ? clampProb(readinessAns.confidence) : 0;

  // 4) Immediate outreach (noul)
  const immediateAns = answers.worth_immediate_outreach;
  const immediateProb = immediateAns?.type === 'noul' ? clampProb(immediateAns.noul) : 0.5;
  const immediateConfidence =
    immediateAns?.type === 'noul' ? clampProb(immediateAns.confidence) : 0.5;

  // 5) Service-line probabilities (4 independent noul checks)
  const serviceKeyPairs: Array<{ key: string; serviceLine: ServiceLine }> = [
    { key: 'fit_annotation_data', serviceLine: 'annotation_data' },
    { key: 'fit_model_evaluation', serviceLine: 'model_evaluation' },
    { key: 'fit_business_systems', serviceLine: 'business_systems' },
    { key: 'fit_ai_agents', serviceLine: 'ai_agents' },
  ];

  const serviceFitScores: LeadDecisionServiceFitItem[] = serviceKeyPairs
    .map(({ key, serviceLine }) => {
      const ans = answers[key];
      const probability = ans?.type === 'noul' ? clampProb(ans.noul) : 0.5;
      const confidence = ans?.type === 'noul' ? clampProb(ans.confidence) : 0.5;
      return {
        service_line: serviceLine,
        probability,
        confidence,
        recommended: probability >= SERVICE_FIT_THRESHOLD,
      };
    })
    .sort((a, b) => b.probability - a.probability);

  const recommendedServiceFit: ServiceLine[] = serviceFitScores
    .filter((s) => s.recommended)
    .map((s) => s.service_line);

  if (recommendedServiceFit.length === 0 && serviceFitScores[0]) {
    recommendedServiceFit.push(serviceFitScores[0].service_line);
  }

  // Deterministic code-composed triage verdict based on calibrated probabilities + confidence
  let triageVerdict: LeadDecisionTriageVerdict = 'review_recommended';
  let triageSummary =
    'Moderate signal or mixed confidence — review probabilities before updating qualification.';

  if (
    immediateProb >= 0.72 &&
    normalizedScore >= 65 &&
    Math.min(priorityConfidence, fitConfidence) >= 0.55
  ) {
    triageVerdict = 'auto_qualify';
    triageSummary = `High-confidence ${priorityChoice} (${fitChoice} fit) lead ready for targeted ACES outreach.`;
  } else if (immediateProb < 0.4 || normalizedScore < 38) {
    triageVerdict = 'hold_or_enrich';
    triageSummary =
      'Low readiness or weak buying signal — gather stronger evidence or decision-maker contact details before pitching.';
  }

  return {
    model: GEMINI_DECISION_MODEL,
    scored_at: new Date().toISOString(),
    triage_verdict: triageVerdict,
    triage_summary: triageSummary,
    recommended_priority: priorityChoice,
    priority: {
      choice: priorityChoice,
      confidence: priorityConfidence,
      probabilities: priorityProbs,
    },
    recommended_fit_tier: fitChoice,
    fit_tier: {
      choice: fitChoice,
      confidence: fitConfidence,
      probabilities: fitProbs,
    },
    outreach_readiness: {
      normalized_score: normalizedScore,
      expected_level: Number(expectedLevel.toFixed(2)),
      max_level: maxLevel,
      top_level: Number.isFinite(topLevel) ? topLevel : Math.round(expectedLevel),
      top_level_label:
        readinessLegend[topLevelKey] || OUTREACH_READINESS_RUBRIC[Math.round(expectedLevel)] || '',
      confidence: readinessConfidence,
      probabilities: readinessProbs,
      legend: readinessLegend,
    },
    worth_immediate_outreach: {
      probability: immediateProb,
      confidence: immediateConfidence,
      recommended: immediateProb >= IMMEDIATE_OUTREACH_THRESHOLD,
    },
    service_fit_scores: serviceFitScores,
    recommended_service_fit: recommendedServiceFit,
    attachment_included: ctx.attachment?.name || null,
    usage: {
      total_input_tokens: response.usage?.total_input_tokens ?? 0,
      total_output_tokens: response.usage?.total_output_tokens ?? 0,
    },
  };
}
