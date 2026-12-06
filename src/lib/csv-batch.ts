import {
  addDaysIsoDate,
  ALL_SERVICE_LINE_IDS,
  inferRecommendedOutcomeOffer,
  normalizeEmail,
  normalizeServiceLine,
} from './constants';
import type { FitTier, LeadPriority, ServiceLine } from './types';

export const ACES_MASTER_TEMPLATE_CSV = `ID,Company,Vertical,Priority,HQ,Recent_Funding,Funding_Date,Key_Contacts_Or_Titles,Website,Annotation_Need,Recommended_Pilot_Offer,Wave
1,Lute,Robotics / VLA & Physical AI,P0,Warsaw & San Mateo CA,$20M Pre-Seed & Seed,Nov 25 2026,"Paweł Budzianowski (CEO); Krzysztof Walas (CTO)",https://lute.ai,30fps egocentric video & manipulation demos plus tactile sequence QA,50-Sample Proof Before Scale (3 days) + Gold Dataset Pack (>98% adjudicated IAA),Week 1 (Dec 2-6)
2,Deepslate,Voice & Conversational AI,P0,Berlin Germany,€7.7M (~$8.8M) Seed,Oct 1 2026,"Paskal Paesler (CEO); Jan Brachthäuser (CTO)",https://deepslate.ai,MOS/CMOS voice evals plus accent/code-switching and turn-taking latency QA,Managed Pre-Release Eval Retainer (<24h Manila Overnight SLA) starting with 50-Sample Proof (3 days),Week 1 (Dec 2-6)
3,MedSight,Clinical & Healthcare AI,P0,San Francisco CA,$18M Series A,Nov 10 2026,"Dr. Hannah Cho (VP Clinical AI); Clinical Safety Lead",https://medsight.health,PRC-licensed MD/RN/PT safety audits & SOAP note hallucination QA for medical VLM,Dedicated Specialist Pod + 50-Sample Proof Before Scale (3 days),Week 1 (Dec 2-6)
4,LexBridge,Legal & Compliance AI,P0,London UK,$24M Series B,Oct 28 2026,"Claire Bennett (VP Product); AI Evaluation Engineer",https://lexbridge.co,Bar-admitted attorney citation grounding & contract redlining evals,Dedicated Specialist Pod + Managed Pre-Release Eval Retainer (<24h Manila Overnight SLA),Week 1 (Dec 2-6)`;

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

const VALID_SERVICES = new Set<ServiceLine>(ALL_SERVICE_LINE_IDS);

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

  // 1. Honor explicit service_fit tokens (including both new 4-pillar labels/IDs and legacy stored values)
  if (row.service_fit) {
    for (const token of row.service_fit.split(/[;|,]+/).map((s) => s.trim()).filter(Boolean)) {
      const normalized = normalizeServiceLine(token);
      if (normalized && VALID_SERVICES.has(normalized)) {
        out.add(normalized);
        continue;
      }
      const lowerToken = token.toLowerCase();
      if (/(collect|egocentric|vla|capture|30fps|teleop|trajectory|trajectories)/.test(lowerToken)) {
        out.add('data_collection');
      } else if (/(annot|gold|label|segment|lidar|ocr|caption|sft|dataset)/.test(lowerToken)) {
        out.add('annotation_data');
      } else if (/(pod|domain\s*expert|clinician|md|rn|pt|attorney|lawyer|specialist)/.test(lowerToken)) {
        out.add('domain_expert_pods');
      } else if (/(eval|rlhf|rubric|qa|red-team|verif|grade|rank|audit|mos|cmos)/.test(lowerToken)) {
        out.add('model_evaluation');
      } else if (/(business\s*system|erp|crm|pos|payroll)/.test(lowerToken)) {
        out.add('business_systems');
      } else if (/(digital\s*employee|smb\s*agent|ai_agents)/.test(lowerToken)) {
        out.add('ai_agents');
      }
    }
  }

  const combined = `${row.industry || ''} ${row.buying_signal || ''} ${row.proposed_pitch || ''}`.toLowerCase();

  // 2. Domain Expert Pods: Clinical/Healthcare (MD/RN/PT), Legal/Compliance (Bar-admitted JD), high-stakes STEM/Finance
  const isClinicalOrLegal =
    /(clinical|healthcare|health\s*ai|medical|soap\s*note|ambient\s*scribe|triage|radiology|pathology|mri|physician|doctor|nurse|physical\s*therap|clinician|hipaa|fda|legal|law\s*firm|attorney|lawyer|bar-admitted|contract\s*redlin|citation\s*ground|regulatory|compliance|litigation|paralegal|domain\s*expert|specialist\s*pod)/.test(
      combined
    );
  if (isClinicalOrLegal) {
    out.add('domain_expert_pods');
  }

  // 3. Data Collection (Multimodal & VLA): Robotics/VLA, 30fps egocentric video, manipulation demos, GUI trajectories, multilingual voice capture
  const isCollection =
    /(data\s*collection|egocentric|30fps|vla|robot|embodied|manipulation|world\s*model|teleop|tactile|capture|gui\s*agent|computer-use|browser-agent|desktop\s*gui|trajectory|trajectories|demonstration|demos|speech\s*capture|voice\s*capture|multilingual\s*corpus|taglish\s*corpus|acoustic\s*recording)/.test(
      combined
    );
  if (isCollection) {
    out.add('data_collection');
  }

  // 4. Managed Model Evaluation: Voice MOS/CMOS, turn-taking latency, hallucination QA, citation grounding, RLHF, red-teaming, pre-release evals
  const isEvaluation =
    /(eval|rlhf|rubric|mos|cmos|turn-taking|latency|acoustic\s*noise|code-switch|accent|prosody|hallucination|citation|redlin|red-team|safety\s*audit|preference|ranking|grading|graded|verification|verify|benchmark|regression|pre-release|adjudicat|qa|audit|reliability)/.test(
      combined
    );
  if (isEvaluation) {
    out.add('model_evaluation');
  }

  // 5. Annotation & Gold Datasets: Chart/OCR series-swap grounding, VLM/Document AI, ASR transcription/diarization, segmentation, SFT gold packs
  const isAnnotation =
    /(annotat|gold\s*dataset|label|segment|transcri|diariz|ocr|chart|series-swap|document\s*ai|vlm|bounding|cuboid|lidar|frame-level|action\s*tag|sft|curation|tagging|multimodal\s*dataset|dataset\s*pack)/.test(
      combined
    );
  if (isAnnotation) {
    out.add('annotation_data');
  }

  // Voice AI without explicit capture/annotation defaults to Managed Model Evaluation + Data Collection
  if (
    out.size === 0 &&
    /(voice\s*ai|speech|audio|asr|tts|conversational\s*ai|tagalog|taglish)/.test(combined)
  ) {
    out.add('model_evaluation');
    out.add('data_collection');
  }

  // Legacy business systems fallback ONLY when no flagship AI pillar matched and legacy ops tooling is signaled
  if (
    out.size === 0 &&
    /(business\s*system|pos|payroll|erp|dispatch\s*tracker|booking\s*system|internal\s*crm)/.test(
      combined
    )
  ) {
    out.add('business_systems');
  }

  if (out.size === 0) {
    out.add('model_evaluation');
    out.add('annotation_data');
  }

  // Order pillars cleanly so the highest-intent primary pillar is index 0
  const priorityOrder: ServiceLine[] = isClinicalOrLegal
    ? ['domain_expert_pods', 'model_evaluation', 'annotation_data', 'data_collection', 'business_systems', 'ai_agents']
    : isCollection
      ? ['data_collection', 'annotation_data', 'model_evaluation', 'domain_expert_pods', 'business_systems', 'ai_agents']
      : isEvaluation
        ? ['model_evaluation', 'domain_expert_pods', 'annotation_data', 'data_collection', 'business_systems', 'ai_agents']
        : ['annotation_data', 'data_collection', 'model_evaluation', 'domain_expert_pods', 'business_systems', 'ai_agents'];

  return Array.from(out).sort((a, b) => priorityOrder.indexOf(a) - priorityOrder.indexOf(b));
}

export function inferRecommendedOfferFromBatchRow(
  row: {
    industry?: string;
    buying_signal?: string;
    proposed_pitch?: string;
  },
  serviceFit?: ServiceLine[]
): string {
  const explicit = (row.proposed_pitch || '').trim();
  if (explicit) return explicit;
  const fit = serviceFit && serviceFit.length > 0 ? serviceFit : inferServiceFitFromBatchRow(row);
  const offer = inferRecommendedOutcomeOffer(
    fit,
    `${row.industry || ''} ${row.buying_signal || ''}`
  );
  return offer.pitchLine;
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
