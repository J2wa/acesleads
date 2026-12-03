import { addDaysIsoDate, normalizeEmail } from './constants';
import type { FitTier, LeadPriority, ServiceLine } from './types';

export const ACES_MASTER_TEMPLATE_CSV = `ID,Company,Vertical,Priority,HQ,Recent_Funding,Funding_Date,Key_Contacts_Or_Titles,Website,Annotation_Need,Recommended_Pilot_Offer,Wave
1,Lute,Robotics / Physical AI,P0,Warsaw & San Mateo CA,$20M Pre-Seed & Seed,Nov 25 2026,"Paweł Budzianowski (CEO); Krzysztof Walas (CTO)",https://lute.ai,Multimodal vision + tactile sequence labeling & robot data QA,48-hr pilot: 500 vision/tactile clips labeled + IAA report,Week 1 (Dec 2-6)
2,Embo,Robotics / World Models,P0,San Francisco CA,$110M Seed (a16z/Nvidia),Nov 23 2026,"Danijar Hafner (Founder & CEO); Head of ML Data",https://embo.com,Fine-grained motor-skill video segmentation & trajectory labeling,Dedicated 5-person pod for 1-week trajectory & video QA,Week 1 (Dec 2-6)
5,Deepslate,Voice / Multilingual AI,P0,Berlin Germany,€7.7M (~$8.8M) Seed,Oct 1 2026,"Paskal Paesler (CEO); Jan Brachthäuser (CTO)",https://deepslate.ai,European speech-to-speech datasets & prosody QA across 27 languages,10 hrs multilingual transcription/diarization + eval rubric,Week 1 (Dec 2-6)`;

export interface BatchCsvRowInput {
  external_id?: string;
  name: string;
  website?: string;
  industry?: string; // Vertical
  priority?: string; // P0 | P1 | P2
  region?: string; // HQ
  recent_funding?: string;
  funding_date?: string;
  key_contacts_or_titles?: string;
  buying_signal?: string; // Annotation_Need
  proposed_pitch?: string; // Recommended_Pilot_Offer
  outreach_wave?: string; // Wave
  company_size?: string;
  source?: string;
  source_url?: string;
  date_found?: string;
  service_fit?: string;
  fit_tier?: string;
  contact_name?: string;
  contact_role?: string;
  contact_email?: string;
  contact_linkedin?: string;
  contact_whatsapp?: string;
  notes?: string;
}

export interface BatchColumnMap {
  external_id: number;
  name: number;
  industry: number;
  priority: number;
  region: number;
  recent_funding: number;
  funding_date: number;
  key_contacts_or_titles: number;
  website: number;
  buying_signal: number;
  proposed_pitch: number;
  outreach_wave: number;
  source: number;
  service_fit: number;
  contact_name: number;
  contact_role: number;
  contact_email: number;
  contact_linkedin: number;
  notes: number;
}

export interface ParsedContactEntry {
  full_name: string;
  role: string;
  email: string;
  linkedin_url: string;
  whatsapp: string;
  is_primary: boolean;
}

const VALID_SERVICES = new Set<ServiceLine>([
  'annotation_data',
  'model_evaluation',
  'business_systems',
  'ai_agents',
]);

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function detectBatchCsvColumns(headers: string[]): {
  colMap: BatchColumnMap;
  isAcesMasterFormat: boolean;
} {
  const norm = headers.map(normalizeHeaderKey);

  const findExactOrIncludes = (exact: string[], partial: string[]): number => {
    const exactIdx = norm.findIndex((h) => exact.includes(h));
    if (exactIdx >= 0) return exactIdx;
    return norm.findIndex((h) => partial.some((p) => h.includes(p)));
  };

  const colMap: BatchColumnMap = {
    external_id: findExactOrIncludes(['id', 'externalid', 'leadid'], []),
    name: findExactOrIncludes(
      ['company', 'companyname', 'organization', 'account'],
      ['company', 'organization']
    ),
    industry: findExactOrIncludes(
      ['vertical', 'industry', 'sector', 'category'],
      ['vertical', 'industry', 'sector']
    ),
    priority: findExactOrIncludes(['priority', 'tier', 'prio'], ['priority']),
    region: findExactOrIncludes(['hq', 'region', 'location', 'country', 'city'], ['hq', 'region', 'location']),
    recent_funding: findExactOrIncludes(['recentfunding', 'funding', 'fundinground'], ['funding']),
    funding_date: findExactOrIncludes(['fundingdate', 'rounddate'], ['fundingdate']),
    key_contacts_or_titles: findExactOrIncludes(
      ['keycontactsortitles', 'keycontacts', 'contacts', 'decisionmakers'],
      ['keycontact', 'contactsortitle']
    ),
    website: findExactOrIncludes(['website', 'url', 'domain', 'site'], ['website', 'domain', 'url']),
    buying_signal: findExactOrIncludes(
      ['annotationneed', 'buyingsignal', 'signal', 'need', 'reason'],
      ['annotationneed', 'signal', 'need']
    ),
    proposed_pitch: findExactOrIncludes(
      ['recommendedpilotoffer', 'pilotoffer', 'proposedpitch', 'pitch', 'offer'],
      ['pilot', 'pitch', 'offer']
    ),
    outreach_wave: findExactOrIncludes(['wave', 'outreachwave', 'batch', 'sprint'], ['wave']),
    source: findExactOrIncludes(['source', 'leadsource'], ['source']),
    service_fit: findExactOrIncludes(['servicefit', 'services', 'acesfit'], ['servicefit']),
    contact_name: findExactOrIncludes(['contactname', 'fullname', 'person'], ['contactname']),
    contact_role: findExactOrIncludes(['contactrole', 'role', 'title'], ['contactrole']),
    contact_email: findExactOrIncludes(['contactemail', 'email', 'workemail'], ['email']),
    contact_linkedin: findExactOrIncludes(['contactlinkedin', 'linkedin', 'linkedinurl'], ['linkedin']),
    notes: findExactOrIncludes(['notes', 'comments', 'summary'], ['note']),
  };

  // Fallback for "name" if CSV simply has a "Name" header and no "Company" header
  if (colMap.name < 0) {
    colMap.name = norm.findIndex((h) => h === 'name');
  }

  // Prevent funding_date column from colliding with recent_funding
  if (colMap.recent_funding >= 0 && colMap.recent_funding === colMap.funding_date) {
    const alt = norm.findIndex((h, idx) => idx !== colMap.funding_date && h.includes('funding'));
    colMap.recent_funding = alt;
  }

  const isAcesMasterFormat =
    colMap.name >= 0 &&
    colMap.buying_signal >= 0 &&
    colMap.proposed_pitch >= 0 &&
    (colMap.priority >= 0 || colMap.outreach_wave >= 0 || colMap.key_contacts_or_titles >= 0);

  return { colMap, isAcesMasterFormat };
}

export function normalizePriority(raw?: string): LeadPriority {
  const clean = (raw || '').trim().toUpperCase();
  if (clean === 'P0' || clean === 'HIGH' || clean === 'TIER 1' || clean === '1') return 'P0';
  if (clean === 'P1' || clean === 'MEDIUM' || clean === 'TIER 2' || clean === '2') return 'P1';
  if (clean === 'P2' || clean === 'LOW' || clean === 'EXPLORATORY' || clean === 'TIER 3' || clean === '3') {
    return 'P2';
  }
  return '';
}

export function priorityToFitTier(priority: LeadPriority, explicitFitTier?: string): FitTier {
  const clean = (explicitFitTier || '').trim().toLowerCase();
  if (clean === 'high' || clean === 'medium' || clean === 'exploratory') return clean;
  if (priority === 'P0') return 'high';
  if (priority === 'P1') return 'medium';
  if (priority === 'P2') return 'exploratory';
  return 'medium';
}

export function inferServiceFitFromBatchRow(row: {
  service_fit?: string;
  industry?: string;
  buying_signal?: string;
  proposed_pitch?: string;
}): ServiceLine[] {
  const out = new Set<ServiceLine>();

  if (row.service_fit) {
    for (const token of row.service_fit.toLowerCase().split(/[;|,]+/).map((s) => s.trim())) {
      if (VALID_SERVICES.has(token as ServiceLine)) {
        out.add(token as ServiceLine);
      } else if (/(annot|data|speech|video|label|segment|lidar|ocr|audio|caption)/.test(token)) {
        out.add('annotation_data');
      } else if (/(eval|rlhf|rubric|qa|red-team|verif|grade|rank|audit)/.test(token)) {
        out.add('model_evaluation');
      } else if (/(system|platform|workflow|integrat|tool|ops)/.test(token)) {
        out.add('business_systems');
      } else if (/(agent|assistant|browser|copilot|desktop)/.test(token)) {
        out.add('ai_agents');
      }
    }
  }

  const combined = `${row.industry || ''} ${row.buying_signal || ''} ${row.proposed_pitch || ''}`.toLowerCase();

  if (
    /(label|annotat|segment|transcri|diariz|speech|audio|video|frame|lidar|cuboid|ocr|dataset|clip|bounding|trajectory|trajectories|imagery|pathology|radiology|mri|tactile|multimodal|curation|sft|accent|dialect|tagging)/.test(
      combined
    )
  ) {
    out.add('annotation_data');
  }

  if (
    /(eval|rlhf|rubric|qa|preference|ranking|grading|graded|red-team|hallucination|verification|verify|benchmark|mos|safety|supervision|reliability|audit)/.test(
      combined
    )
  ) {
    out.add('model_evaluation');
  }

  if (/(agent|agentic|assistant|browser-agent|web-agent|desktop gui|computer-use)/.test(combined)) {
    out.add('ai_agents');
  }

  if (/(tool partner|saas|workflow delivery|enterprise governance|home health ai os)/.test(combined)) {
    out.add('business_systems');
  }

  if (out.size === 0) {
    out.add('annotation_data');
  }

  return Array.from(out);
}

export function inferSourceFromBatchRow(industry?: string, explicitSource?: string): string {
  if (explicitSource && explicitSource.trim()) return explicitSource.trim();
  const vertical = (industry || '').trim();
  const lower = vertical.toLowerCase();
  if (lower.startsWith('channel:')) {
    if (lower.includes('rfp') || lower.includes('tender') || lower.includes('marketplace')) {
      return 'Vendor Call / RFP';
    }
    if (lower.includes('referral') || lower.includes('vc') || lower.includes('partner')) {
      return 'Referral';
    }
    if (lower.includes('demo day')) {
      return 'Event / Community';
    }
    return 'Outbound Research';
  }
  return 'CSV Import';
}

export function parseKeyContactsOrTitles(
  raw?: string,
  explicitName?: string,
  explicitRole?: string,
  explicitEmail?: string,
  explicitLinkedin?: string,
  explicitWhatsapp?: string
): ParsedContactEntry[] {
  const results: ParsedContactEntry[] = [];
  const cleanEmail = normalizeEmail(explicitEmail);

  if (explicitName?.trim() || cleanEmail) {
    results.push({
      full_name: explicitName?.trim() || cleanEmail || 'Primary Contact',
      role: (explicitRole || '').trim(),
      email: cleanEmail,
      linkedin_url: (explicitLinkedin || '').trim(),
      whatsapp: (explicitWhatsapp || '').trim(),
      is_primary: true,
    });
  }

  if (raw && raw.trim()) {
    const parts = raw
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean);

    for (const part of parts) {
      // Match "Name (Role)" e.g. "Paweł Budzianowski (CEO)" or "Danijar Hafner (Founder & CEO)"
      const match = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(part);
      let fullName = part;
      let role = '';

      if (match) {
        const left = match[1].trim();
        const paren = match[2].trim();
        // Avoid misparsing "Founders (20-person lab)" as a person with role "20-person lab"
        if (/^founders?$/i.test(left)) {
          fullName = part;
          role = 'Founders';
        } else {
          fullName = left;
          role = paren;
        }
      } else {
        // Generic target title like "Head of ML Data" or "CTO / Head of ML"
        fullName = part;
        role = part;
      }

      const alreadyListed = results.some(
        (r) => r.full_name.toLowerCase() === fullName.toLowerCase()
      );
      if (!alreadyListed) {
        results.push({
          full_name: fullName,
          role,
          email: '',
          linkedin_url: '',
          whatsapp: '',
          is_primary: results.length === 0,
        });
      }
    }
  }

  return results;
}

export function waveToNextActionDate(wave?: string): string {
  const lower = (wave || '').toLowerCase();
  if (lower.includes('week 3')) return addDaysIsoDate(13);
  if (lower.includes('week 2') && !lower.includes('week 1')) return addDaysIsoDate(6);
  return addDaysIsoDate(0);
}

export function buildBatchRowsFromParsedCsv(
  rows: string[][],
  colMap: BatchColumnMap
): BatchCsvRowInput[] {
  const get = (r: string[], idx: number) => (idx >= 0 ? (r[idx] || '').trim() : '');
  return rows.map((r) => ({
    external_id: get(r, colMap.external_id),
    name: get(r, colMap.name),
    industry: get(r, colMap.industry),
    priority: get(r, colMap.priority),
    region: get(r, colMap.region),
    recent_funding: get(r, colMap.recent_funding),
    funding_date: get(r, colMap.funding_date),
    key_contacts_or_titles: get(r, colMap.key_contacts_or_titles),
    website: get(r, colMap.website),
    buying_signal: get(r, colMap.buying_signal),
    proposed_pitch: get(r, colMap.proposed_pitch),
    outreach_wave: get(r, colMap.outreach_wave),
    source: get(r, colMap.source),
    service_fit: get(r, colMap.service_fit),
    contact_name: get(r, colMap.contact_name),
    contact_role: get(r, colMap.contact_role),
    contact_email: get(r, colMap.contact_email),
    contact_linkedin: get(r, colMap.contact_linkedin),
    notes: get(r, colMap.notes),
  }));
}
