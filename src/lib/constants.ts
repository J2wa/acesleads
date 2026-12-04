import type {
  FitTier,
  OpportunityStage,
  OutreachChannel,
  ReplyStatus,
  Role,
  ServiceLine,
  TemplateServiceLine,
} from './types';

export const SERVICE_LINES: Array<{
  id: ServiceLine;
  code: string;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'annotation_data',
    code: '01',
    label: 'Annotation & Data Collection',
    shortLabel: 'Annotation & Data',
    description: 'Speech, video, egocentric, multilingual (Tagalog/SEA), multimodal & SFT datasets.',
  },
  {
    id: 'model_evaluation',
    code: '02',
    label: 'Model Evaluation',
    shortLabel: 'Model Evaluation',
    description: 'RLHF, VLM reasoning, domain QA (medical, legal, finance), rubrics & safety review.',
  },
  {
    id: 'business_systems',
    code: '03',
    label: 'Business Systems',
    shortLabel: 'Business Systems',
    description: 'Internal workflows, operational automation, web apps, and data system integrations.',
  },
  {
    id: 'ai_agents',
    code: '04',
    label: 'AI Agents',
    shortLabel: 'AI Agents',
    description: 'Custom digital employees for inbox triage, research, reporting, and follow-ups.',
  },
];

export const SERVICE_LINE_MAP: Record<TemplateServiceLine, { label: string; shortLabel: string; code: string }> = {
  annotation_data: {
    label: 'Annotation & Data Collection',
    shortLabel: 'Annotation & Data',
    code: '01',
  },
  model_evaluation: {
    label: 'Model Evaluation',
    shortLabel: 'Model Evaluation',
    code: '02',
  },
  business_systems: {
    label: 'Business Systems',
    shortLabel: 'Business Systems',
    code: '03',
  },
  ai_agents: {
    label: 'AI Agents',
    shortLabel: 'AI Agents',
    code: '04',
  },
  general: {
    label: 'General / Multi-Service',
    shortLabel: 'General',
    code: '00',
  },
};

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

export function buildGmailComposeUrl(params: {
  to?: string | null;
  subject?: string | null;
  body?: string | null;
}): string {
  const parts = ['view=cm', 'fs=1'];
  if (params.to?.trim()) parts.push(`to=${encodeURIComponent(params.to.trim())}`);
  if (params.subject?.trim()) parts.push(`su=${encodeURIComponent(params.subject.trim())}`);
  if (params.body) parts.push(`body=${encodeURIComponent(params.body)}`);
  return `https://mail.google.com/mail/?${parts.join('&')}`;
}

