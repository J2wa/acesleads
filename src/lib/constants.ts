import type {
  AiIcpModality,
  CoreServiceLine,
  FitTier,
  LegacyServiceLine,
  OpportunityStage,
  OutreachChannel,
  ReplyStatus,
  Role,
  ServiceLine,
  TemplateServiceLine,
} from './types';

export interface ServiceLineMeta {
  id: TemplateServiceLine;
  code: string;
  label: string;
  shortLabel: string;
  description: string;
  recommendedOffer: string;
  sla: string;
  isLegacy?: boolean;
}

/**
 * ACES Intelligence 4 Flagship AI Pillars (Primary GTM Taxonomy).
 * `annotation_data` and `model_evaluation` reuse their original DB IDs so all
 * existing rows seamlessly display under the upgraded AI-native taxonomy.
 */
export const SERVICE_LINES: Array<ServiceLineMeta & { id: CoreServiceLine }> = [
  {
    id: 'data_collection',
    code: '01',
    label: 'Data Collection (Multimodal & VLA)',
    shortLabel: 'Data Collection',
    description:
      '30fps egocentric video & manipulation demos, Taglish/SEA multilingual voice capture, GUI agent trajectories & real-world multimodal datasets.',
    recommendedOffer: '50-Sample Proof Before Scale (3 days)',
    sla: '3 business days for 50-sample proof · >97% capture spec compliance',
    isLegacy: false,
  },
  {
    id: 'annotation_data',
    code: '02',
    label: 'Annotation & Gold Datasets',
    shortLabel: 'Annotation & Gold',
    description:
      'AI-pre-labeled + structured disagreement adjudication for chart/OCR series-swap grounding, ASR diarization, video action tags & SFT gold packs.',
    recommendedOffer: 'Gold Dataset Pack + 50-Sample Proof Before Scale (3 days)',
    sla: '3 business days for 50-sample proof · >98% adjudicated IAA',
    isLegacy: false,
  },
  {
    id: 'model_evaluation',
    code: '03',
    label: 'Managed Model Evaluation',
    shortLabel: 'Managed Eval',
    description:
      'MOS/CMOS voice evals, turn-taking latency QA, clinical/legal hallucination & citation audits, VLM reasoning & pre-release regression suites.',
    recommendedOffer: 'Managed Pre-Release Eval Retainer (<24h Manila Overnight SLA)',
    sla: '<24h Manila overnight turnaround · disagreement-adjudicated rubrics',
    isLegacy: false,
  },
  {
    id: 'domain_expert_pods',
    code: '04',
    label: 'Domain Expert Pods',
    shortLabel: 'Domain Expert Pods',
    description:
      'Dedicated PRC-licensed MD/RN/PT clinicians, Bar-admitted attorneys & senior STEM/multimodal specialists embedded on ongoing eval & RLHF loops.',
    recommendedOffer: 'Dedicated Specialist Pod + 50-Sample Calibration Proof (3 days)',
    sla: '3-day 50-sample calibration · <24h Manila overnight review loop',
    isLegacy: false,
  },
];

/**
 * Legacy service lines preserved for 100% backward compatibility with existing
 * stored rows, CSV imports, inbound webhooks, and Supabase schemas.
 */
export const LEGACY_SERVICE_LINES: Array<ServiceLineMeta & { id: LegacyServiceLine }> = [
  {
    id: 'business_systems',
    code: '05',
    label: 'Business Systems',
    shortLabel: 'Business Systems',
    description:
      'Legacy service line: internal workflows, operational automation, web apps, and data system integrations.',
    recommendedOffer: 'Scoped Workflow & Ops System Audit',
    sla: 'Milestone-based delivery',
    isLegacy: true,
  },
  {
    id: 'ai_agents',
    code: '06',
    label: 'AI Agents',
    shortLabel: 'AI Agents',
    description:
      'Legacy service line: custom workflow agents for inbox triage, research, reporting, and follow-ups.',
    recommendedOffer: 'Scoped Agent Workflow Evaluation & Prototype',
    sla: 'Milestone-based delivery',
    isLegacy: true,
  },
];

export const ALL_SERVICE_LINES: Array<ServiceLineMeta & { id: ServiceLine }> = [
  ...SERVICE_LINES,
  ...LEGACY_SERVICE_LINES,
];

export const CORE_SERVICE_LINE_IDS: CoreServiceLine[] = SERVICE_LINES.map((s) => s.id);
export const ALL_SERVICE_LINE_IDS: ServiceLine[] = ALL_SERVICE_LINES.map((s) => s.id);

export const SERVICE_LINE_MAP: Record<TemplateServiceLine, ServiceLineMeta> = {
  data_collection: SERVICE_LINES[0],
  annotation_data: SERVICE_LINES[1],
  model_evaluation: SERVICE_LINES[2],
  domain_expert_pods: SERVICE_LINES[3],
  business_systems: LEGACY_SERVICE_LINES[0],
  ai_agents: LEGACY_SERVICE_LINES[1],
  general: {
    id: 'general',
    code: '00',
    label: 'General / Multi-Pillar AI',
    shortLabel: 'General',
    description: 'Cross-pillar AI data, evaluation, and domain expert delivery.',
    recommendedOffer: '50-Sample Proof Before Scale (3 days)',
    sla: '3 business days for 50-sample proof · <24h Manila overnight SLA',
    isLegacy: false,
  },
};

const SERVICE_LINE_ALIASES: Record<string, ServiceLine> = {
  data_collection: 'data_collection',
  'data collection': 'data_collection',
  'data collection (multimodal & vla)': 'data_collection',
  'multimodal & vla': 'data_collection',
  'multimodal data collection': 'data_collection',
  annotation_data: 'annotation_data',
  annotation_gold: 'annotation_data',
  'annotation & gold datasets': 'annotation_data',
  'annotation & data collection': 'annotation_data',
  'annotation & data': 'annotation_data',
  'gold datasets': 'annotation_data',
  model_evaluation: 'model_evaluation',
  'managed model evaluation': 'model_evaluation',
  'model evaluation': 'model_evaluation',
  'managed eval': 'model_evaluation',
  domain_expert_pods: 'domain_expert_pods',
  'domain expert pods': 'domain_expert_pods',
  'domain experts': 'domain_expert_pods',
  'specialist pods': 'domain_expert_pods',
  business_systems: 'business_systems',
  'business systems': 'business_systems',
  ai_agents: 'ai_agents',
  'ai agents': 'ai_agents',
};

/**
 * Resolves any stored enum ID or legacy/display label into a valid ServiceLine.
 */
export function normalizeServiceLine(raw?: string | null): ServiceLine | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  if (SERVICE_LINE_ALIASES[clean]) return SERVICE_LINE_ALIASES[clean];
  const underscored = clean.replace(/[\s/&()-]+/g, '_').replace(/^_+|_+$/g, '');
  if (SERVICE_LINE_ALIASES[underscored]) return SERVICE_LINE_ALIASES[underscored];
  return null;
}

export function getServiceLineMeta(raw?: string | null): ServiceLineMeta {
  if (!raw) return SERVICE_LINE_MAP.general;
  if (raw === 'general') return SERVICE_LINE_MAP.general;
  const normalized = normalizeServiceLine(raw);
  if (normalized) return SERVICE_LINE_MAP[normalized];
  return {
    id: 'general',
    code: '00',
    label: raw,
    shortLabel: raw,
    description: '',
    recommendedOffer: '50-Sample Proof Before Scale (3 days)',
    sla: '3 business days · <24h Manila overnight SLA',
  };
}

/**
 * Fallback mapper for older Supabase deployments whose CHECK constraint has not
 * yet applied migration 009_ai_native_service_lines.sql.
 */
export function toSupabaseLegacyServiceLine<T extends TemplateServiceLine>(line: T): T {
  if (line === 'data_collection') return 'annotation_data' as T;
  if (line === 'domain_expert_pods') return 'model_evaluation' as T;
  return line;
}

export interface AiIcpPreset {
  id: AiIcpModality;
  name: string;
  shortLabel: string;
  primaryPillar: CoreServiceLine;
  secondaryPillar: CoreServiceLine;
  recommendedOffer: string;
  sla: string;
  alertName: string;
  alertKeywords: string;
  autoHuntPrompt: string;
  buyingSignals: string[];
  deliverables: string[];
}

export const AI_ICP_PRESETS: AiIcpPreset[] = [
  {
    id: 'voice_conversational_ai',
    name: 'Voice & Conversational AI',
    shortLabel: 'Voice & Conversational AI',
    primaryPillar: 'model_evaluation',
    secondaryPillar: 'data_collection',
    recommendedOffer: 'Managed Pre-Release Eval Retainer (<24h Manila Overnight SLA)',
    sla: '<24h Manila overnight turnaround · 50-sample proof in 3 business days',
    alertName: 'Voice & Conversational AI — MOS/CMOS & Code-Switching',
    alertKeywords:
      'voice AI conversational agent Seed Series A B C hiring "AI Evaluation Engineer" OR "Speech Data Ops" MOS CMOS accents Taglish multilingual code-switching turn-taking latency acoustic noise',
    autoHuntPrompt:
      'Seed–Series C Voice & Conversational AI startups launching speech agents or hiring AI Evaluation Engineers / Speech Data Ops needing MOS/CMOS evals, accent/Taglish code-switching QA, acoustic noise testing, and turn-taking latency audits',
    buyingSignals: [
      'Seed–Series C funding round in voice AI, speech-to-speech, or real-time voice agents',
      'Recent voice model, low-latency agent, or multilingual ASR/TTS launch',
      'Hiring AI Evaluation Engineer, Speech Data Ops, or Audio RLHF Lead',
    ],
    deliverables: [
      'MOS/CMOS perceptual scoring with timestamped prosody & turn-taking latency flags',
      'Accent, acoustic noise & Taglish/multilingual code-switching Gold Dataset Packs',
      'AI-pre-labeled + structured disagreement adjudication returned <24h Manila overnight',
    ],
  },
  {
    id: 'clinical_healthcare_ai',
    name: 'Clinical & Healthcare AI',
    shortLabel: 'Clinical & Healthcare AI',
    primaryPillar: 'domain_expert_pods',
    secondaryPillar: 'model_evaluation',
    recommendedOffer: 'Dedicated Specialist Pod (PRC-Licensed MD/RN/PT) + 50-Sample Proof (3 days)',
    sla: '3-day 50-sample safety proof · <24h Manila overnight clinical QA',
    alertName: 'Clinical & Healthcare AI — Safety Audit & SOAP QA',
    alertKeywords:
      'clinical AI healthcare ambient scribe medical VLM Seed Series A B C hiring "Clinical Safety Lead" OR "RLHF" OR "AI Evaluation" SOAP note hallucination QA medical triage',
    autoHuntPrompt:
      'Seed–Series C Clinical & Healthcare AI companies launching ambient scribes, triage copilots, or medical VLMs, or hiring Clinical Safety Leads / RLHF reviewers needing PRC-licensed MD/RN/PT safety audits and SOAP hallucination QA',
    buyingSignals: [
      'Seed–Series C funding in ambient clinical documentation, triage AI, or medical imaging VLM',
      'Recent clinical assistant, SOAP generator, or diagnostic VLM release',
      'Hiring Clinical Safety Lead, Medical AI Evaluator, or Healthcare RLHF Specialist',
    ],
    deliverables: [
      'PRC-licensed MD/RN/PT clinical safety audits & SOAP note hallucination grading',
      'Medical VLM reasoning verification with structured senior clinician adjudication',
      '50-Sample Proof Before Scale delivered in 3 business days with error taxonomy',
    ],
  },
  {
    id: 'legal_compliance_ai',
    name: 'Legal & Compliance AI',
    shortLabel: 'Legal & Compliance AI',
    primaryPillar: 'domain_expert_pods',
    secondaryPillar: 'model_evaluation',
    recommendedOffer: 'Dedicated Specialist Pod (Bar-Admitted Attorneys) + Pre-Release Eval Retainer',
    sla: '3-day 50-sample citation proof · <24h Manila overnight eval SLA',
    alertName: 'Legal & Compliance AI — Citation Grounding & Redlining',
    alertKeywords:
      'legal AI contract redlining regulatory compliance Seed Series A B C hiring "AI Evaluation Engineer" OR "Legal RLHF" OR "Attorney Reviewer" citation grounding hallucination red-teaming',
    autoHuntPrompt:
      'Seed–Series C Legal & Compliance AI startups launching contract redlining or legal research models, or hiring AI Evaluation Engineers / Legal RLHF leads needing Bar-admitted attorney citation grounding and regulatory policy red-teaming',
    buyingSignals: [
      'Seed–Series C funding in legal research AI, contract redlining, or regulatory compliance copilot',
      'Recent legal agent, clause extraction, or compliance policy model launch',
      'Hiring AI Evaluation Engineer, Legal Data Ops, or Contract RLHF Attorney',
    ],
    deliverables: [
      'Bar-admitted attorney citation grounding & hallucination audits on real filings',
      'Contract redlining preference evals & regulatory policy red-teaming suites',
      'AI-pre-labeled + structured disagreement adjudication on <24h Manila overnight SLA',
    ],
  },
  {
    id: 'multimodal_vlm_robotics',
    name: 'Multimodal VLM, Document AI & Robotics/VLA',
    shortLabel: 'VLM, Document AI & Robotics/VLA',
    primaryPillar: 'data_collection',
    secondaryPillar: 'annotation_data',
    recommendedOffer: '50-Sample Proof Before Scale (3 days) + Gold Dataset Pack',
    sla: '3-day 50-clip/50-sample proof · >98% adjudicated IAA',
    alertName: 'Multimodal VLM, Document AI & Robotics/VLA Signals',
    alertKeywords:
      'robotics VLA egocentric video manipulation GUI agent trajectories document AI VLM chart OCR Seed Series A B C hiring "Data Ops" OR "AI Evaluation Engineer" OR "RLHF" series-swap grounding',
    autoHuntPrompt:
      'Seed–Series C Robotics/VLA, GUI Agent, and Multimodal VLM/Document AI startups launching vision models or hiring Data Ops / AI Evaluation Engineers needing 30fps egocentric manipulation demos, GUI trajectories, or chart/OCR series-swap grounding',
    buyingSignals: [
      'Seed–Series C funding in robotics/VLA, world models, computer-use GUI agents, or document VLM',
      'Recent multimodal VLM, browser/GUI agent, or embodied manipulation policy launch',
      'Hiring Data Ops Lead, Robotics Capture Ops, RLHF Engineer, or AI Evaluation Engineer',
    ],
    deliverables: [
      '30fps egocentric video & hand-object manipulation demos with strict capture QA',
      'Chart/OCR series-swap grounding & verified GUI agent trajectories (Gold Dataset Pack)',
      'AI-pre-labeled + structured disagreement adjudication starting with 50-Sample Proof in 3 days',
    ],
  },
];

export interface RecommendedOutcomeOffer {
  pillar: ServiceLine;
  icpModality: AiIcpModality | null;
  offerName: string;
  sla: string;
  pitchLine: string;
}

/**
 * Matches a lead's service fit & text context to the flagship outcome offer
 * (50-Sample Proof Before Scale in 3 days, Managed Pre-Release Eval Retainer
 * with <24h Manila Overnight SLA, Gold Dataset Pack, or Dedicated Specialist Pod).
 */
export function inferRecommendedOutcomeOffer(
  serviceFit: ServiceLine[],
  contextText = ''
): RecommendedOutcomeOffer {
  const lower = contextText.toLowerCase();
  const primary = serviceFit[0] || 'annotation_data';

  // 1. Clinical & Healthcare AI
  if (
    /(clinical|healthcare|health\s*ai|medical|soap\s*note|ambient\s*scribe|triage|radiology|pathology|hipaa|fda|clinician|physician|doctor|nurse|physical\s*therap|patient)/.test(
      lower
    )
  ) {
    return {
      pillar: serviceFit.includes('domain_expert_pods') ? 'domain_expert_pods' : primary,
      icpModality: 'clinical_healthcare_ai',
      offerName: 'Dedicated Specialist Pod + 50-Sample Proof Before Scale (3 days)',
      sla: '3 business days for 50-sample proof · <24h Manila overnight QA',
      pitchLine:
        'Start with a 50-Sample Proof Before Scale (3 business days) led by PRC-licensed MD/RN/PT reviewers with AI-pre-labeled + structured disagreement adjudication for SOAP/hallucination safety QA, scaling into a Dedicated Specialist Pod (<24h Manila overnight SLA).',
    };
  }

  // 2. Legal & Compliance AI
  if (
    /(legal|law\s*firm|attorney|lawyer|contract|redlin|citation|compliance|regulatory|litigation|paralegal|policy\s*red-team|jurisdiction|clause)/.test(
      lower
    )
  ) {
    return {
      pillar: serviceFit.includes('domain_expert_pods') ? 'domain_expert_pods' : primary,
      icpModality: 'legal_compliance_ai',
      offerName: 'Dedicated Specialist Pod + Managed Pre-Release Eval Retainer (<24h Overnight SLA)',
      sla: '3-day 50-sample citation proof · <24h Manila overnight turnaround',
      pitchLine:
        'Run a 50-Sample Proof Before Scale in 3 business days with Bar-admitted attorneys delivering disagreement-adjudicated citation grounding & contract redlining evals, transitioning into a Dedicated Specialist Pod or <24h Manila overnight eval retainer.',
    };
  }

  // 3. Voice & Conversational AI
  if (
    /(voice|speech|audio|asr|tts|mos|cmos|prosody|accent|taglish|tagalog|code-switch|diariz|turn-taking|conversational|acoustic|call\s*center|telephony|multilingual\s*speech)/.test(
      lower
    )
  ) {
    return {
      pillar: serviceFit.includes('model_evaluation') ? 'model_evaluation' : primary,
      icpModality: 'voice_conversational_ai',
      offerName: 'Managed Pre-Release Eval Retainer (<24h Manila Overnight SLA)',
      sla: '<24h Manila overnight turnaround · 50-sample proof in 3 business days',
      pitchLine:
        'Deliver a 50-Sample Proof Before Scale in 3 business days covering MOS/CMOS scoring, accent & Taglish/multilingual code-switching, acoustic noise, and turn-taking latency—then run a Managed Pre-Release Eval Retainer on <24h Manila overnight SLA.',
    };
  }

  // 4. Multimodal VLM, Document AI & Robotics/VLA
  if (
    /(robot|vla|egocentric|embodied|manipulation|world\s*model|teleop|tactile|gui\s*agent|computer-use|browser\s*agent|trajectory|trajectories|vlm|document\s*ai|ocr|chart|series-swap|multimodal|vision|video)/.test(
      lower
    )
  ) {
    const isCapture = /(egocentric|30fps|capture|collection|manipulation|teleop|trajectory|trajectories|demo)/.test(
      lower
    );
    return {
      pillar: isCapture ? 'data_collection' : 'annotation_data',
      icpModality: 'multimodal_vlm_robotics',
      offerName: isCapture
        ? '50-Sample Proof Before Scale (3 days) + Gold Dataset Pack'
        : 'Gold Dataset Pack + 50-Sample Proof Before Scale (3 days)',
      sla: '3 business days for 50-sample proof · >98% adjudicated IAA',
      pitchLine: isCapture
        ? 'Kick off a 50-Sample Proof Before Scale in 3 business days (30fps egocentric manipulation demos or verified GUI trajectories with hardware/spec QA) before scaling into full Multimodal & VLA Data Collection.'
        : 'Deliver a 50-Sample Proof Before Scale in 3 business days using AI-pre-labeled + structured disagreement adjudication for chart/OCR series-swap grounding & VLM Gold Dataset Packs (>98% IAA).',
    };
  }

  // Pillar-based default outcome offers
  if (primary === 'data_collection') {
    return {
      pillar: 'data_collection',
      icpModality: 'multimodal_vlm_robotics',
      offerName: '50-Sample Proof Before Scale (3 days)',
      sla: '3 business days for 50-sample proof',
      pitchLine:
        'Run a 50-Sample Proof Before Scale in 3 business days to validate capture quality, spec compliance, and turnaround before scaling multimodal or VLA data collection.',
    };
  }
  if (primary === 'domain_expert_pods') {
    return {
      pillar: 'domain_expert_pods',
      icpModality: null,
      offerName: 'Dedicated Specialist Pod + 50-Sample Proof (3 days)',
      sla: '3-day 50-sample calibration · <24h Manila overnight SLA',
      pitchLine:
        'Validate a Dedicated Specialist Pod via a 50-Sample Proof Before Scale in 3 business days with structured disagreement adjudication and <24h Manila overnight eval turnaround.',
    };
  }
  if (primary === 'model_evaluation') {
    return {
      pillar: 'model_evaluation',
      icpModality: null,
      offerName: 'Managed Pre-Release Eval Retainer (<24h Manila Overnight SLA)',
      sla: '<24h Manila overnight turnaround · 50-sample proof in 3 business days',
      pitchLine:
        'Start with a 50-Sample Proof Before Scale in 3 business days using AI-pre-labeled + structured disagreement adjudication, then lock in a Managed Pre-Release Eval Retainer (<24h Manila overnight SLA).',
    };
  }

  return {
    pillar: primary,
    icpModality: null,
    offerName: 'Gold Dataset Pack + 50-Sample Proof Before Scale (3 days)',
    sla: '3 business days for 50-sample proof · >98% adjudicated IAA',
    pitchLine:
      'Deliver a 50-Sample Proof Before Scale in 3 business days using AI-pre-labeled + structured disagreement adjudication so your team can benchmark Gold Dataset quality before scaling.',
  };
}

export const PIPELINE_STAGES: Array<{
  id: OpportunityStage;
  label: string;
  shortLabel: string;
  isClosed: boolean;
}> = [
  { id: 'new', label: 'New', shortLabel: 'New', isClosed: false },
  { id: 'qualified', label: 'Qualified', shortLabel: 'Qualified', isClosed: false },
  { id: 'contacted', label: 'Contacted', shortLabel: 'Contacted', isClosed: false },
  { id: 'in_discussion', label: 'In discussion', shortLabel: 'Discussion', isClosed: false },
  { id: 'proposal_pilot', label: 'Proposal or pilot', shortLabel: 'Proposal / Pilot', isClosed: false },
  { id: 'won', label: 'Won', shortLabel: 'Won', isClosed: true },
  { id: 'lost', label: 'Lost', shortLabel: 'Lost', isClosed: true },
];

export const STAGE_LABEL_MAP: Record<OpportunityStage, string> = {
  new: 'New',
  qualified: 'Qualified',
  contacted: 'Contacted',
  in_discussion: 'In discussion',
  proposal_pilot: 'Proposal or pilot',
  won: 'Won',
  lost: 'Lost',
};

export const ACTIVE_STAGES: OpportunityStage[] = [
  'new',
  'qualified',
  'contacted',
  'in_discussion',
  'proposal_pilot',
];

export const OUTREACH_CHANNELS: Array<{ id: OutreachChannel; label: string }> = [
  { id: 'email', label: 'Email' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'call', label: 'Call' },
  { id: 'vendor_application', label: 'Vendor Application' },
  { id: 'meeting', label: 'Meeting' },
];

export const CHANNEL_LABEL_MAP: Record<OutreachChannel, string> = {
  email: 'Email',
  linkedin: 'LinkedIn',
  whatsapp: 'WhatsApp',
  call: 'Call',
  vendor_application: 'Vendor Application',
  meeting: 'Meeting',
};

export const REPLY_STATUSES: Array<{ id: ReplyStatus; label: string }> = [
  { id: 'awaiting', label: 'Awaiting reply' },
  { id: 'positive', label: 'Positive reply' },
  { id: 'meeting_booked', label: 'Meeting booked' },
  { id: 'neutral', label: 'Neutral / info request' },
  { id: 'objection', label: 'Objection / timing' },
  { id: 'no_response', label: 'No response' },
];

export const LEAD_SOURCES = [
  'Vendor Call / RFP',
  'Hiring Post',
  'Referral',
  'LinkedIn Signal',
  'X (Twitter)',
  'Instagram',
  'Facebook',
  'Web Scraper',
  'AI Auto-Hunt',
  'CSV Import',
  'Discovery Alert',
  'Outbound Research',
  'Inbound / Website',
  'Event / Community',
] as const;

export const FIT_TIERS: Array<{ id: FitTier; label: string }> = [
  { id: 'high', label: 'High fit' },
  { id: 'medium', label: 'Medium fit' },
  { id: 'exploratory', label: 'Exploratory' },
];

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Admin',
  manager: 'Manager',
  member: 'Team Member',
};

export function normalizeDomain(input?: string | null): string {
  if (!input) return '';
  let raw = input.trim().toLowerCase();
  if (!raw) return '';
  if (raw.includes('@') && !raw.includes('://')) {
    raw = raw.split('@')[1] || '';
  }
  try {
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = new URL(withProto);
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return raw
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .split('/')[0]
      .split('?')[0]
      .trim()
      .toLowerCase();
  }
}

export function normalizeEmail(input?: string | null): string {
  return (input || '').trim().toLowerCase();
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIsoDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isPaused(pausedUntil?: string | null): boolean {
  if (!pausedUntil) return false;
  return pausedUntil > todayIsoDate();
}

export function isOverdue(nextActionDate?: string | null, pausedUntil?: string | null): boolean {
  if (!nextActionDate || isPaused(pausedUntil)) return false;
  return nextActionDate < todayIsoDate();
}

export function isDueToday(nextActionDate?: string | null, pausedUntil?: string | null): boolean {
  if (!nextActionDate || isPaused(pausedUntil)) return false;
  return nextActionDate === todayIsoDate();
}

export function daysBetween(isoDateOrTimestamp: string, refDate = new Date()): number {
  const parsed = new Date(isoDateOrTimestamp);
  if (Number.isNaN(parsed.getTime())) return 0;
  const diffMs = refDate.getTime() - parsed.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function formatCurrency(amount: number): string {
  if (!Number.isFinite(amount)) return '$0';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const normalized = iso.length === 10 ? `${iso}T00:00:00` : iso;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatRelativeDate(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffDays = Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return formatShortDate(iso);
}

export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const rows: string[][] = [];
  let current: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      current.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      current.push(field.trim());
      if (current.some((cell) => cell.length > 0)) rows.push(current);
      current = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      current.push(field.trim());
      if (current.some((cell) => cell.length > 0)) rows.push(current);
      current = [];
      field = '';
    } else {
      field += ch;
    }
  }

  current.push(field.trim());
  if (current.some((cell) => cell.length > 0)) rows.push(current);

  if (rows.length === 0) return { headers: [], rows: [] };
  const [headers, ...dataRows] = rows;
  return { headers, rows: dataRows };
}

export function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const escapeCell = (val: string | number | null | undefined) => {
    const s = val == null ? '' : String(val);
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  return [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');
}

export function fillTemplateVars(
  template: string,
  vars: Record<string, string | undefined>
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    return vars[key] || `[${key}]`;
  });
}

export const ACES_MAIL_URL = (
  process.env.NEXT_PUBLIC_ACES_MAIL_URL || 'https://mail.acesintelligence.xyz'
).replace(/\/+$/, '');

export function buildAcesMailComposeUrl(params: {
  to?: string | null;
  cc?: string | null;
  subject?: string | null;
  body?: string | null;
}): string {
  const qs = new URLSearchParams();
  qs.set('compose', '1');
  if (params.to?.trim()) qs.set('to', params.to.trim());
  if (params.cc?.trim()) qs.set('cc', params.cc.trim());
  if (params.subject?.trim()) qs.set('subject', params.subject.trim());
  if (params.body) qs.set('body', params.body);
  return `${ACES_MAIL_URL}/#${qs.toString()}`;
}

export function buildGmailComposeUrl(params: {
  to?: string | null;
  subject?: string | null;
  body?: string | null;
}): string {
  return buildAcesMailComposeUrl(params);
}

