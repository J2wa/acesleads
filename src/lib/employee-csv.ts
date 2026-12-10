import { normalizeEmail, parseCsv } from './constants';
import { parseEmailProfileInput } from './email-profile';
import type { EmployeeAvailability } from './types';

export const EMPLOYEE_DOMAIN_PRESETS: string[] = [
  'Clinical & Healthcare AI',
  'Legal & Compliance AI',
  'Voice & Speech AI',
  'Multimodal VLM & Robotics',
  'STEM & Software Engineering',
  'AI Evaluation & QA',
  'Data Operations & Annotation',
  'Product & Solutions',
];

export const EMPLOYEE_AVAILABILITY_OPTIONS: Array<{
  id: EmployeeAvailability;
  label: string;
  pillClass: string;
}> = [
  { id: 'available', label: 'Available', pillClass: 'pill-ok' },
  { id: 'assigned', label: 'Assigned', pillClass: 'pill-blue' },
  { id: 'on_project', label: 'On Project', pillClass: 'pill-warn' },
  { id: 'inactive', label: 'Inactive', pillClass: '' },
];

export const EMPLOYEE_AVAILABILITY_MAP: Record<
  EmployeeAvailability,
  { id: EmployeeAvailability; label: string; pillClass: string }
> = {
  available: EMPLOYEE_AVAILABILITY_OPTIONS[0],
  assigned: EMPLOYEE_AVAILABILITY_OPTIONS[1],
  on_project: EMPLOYEE_AVAILABILITY_OPTIONS[2],
  inactive: EMPLOYEE_AVAILABILITY_OPTIONS[3],
};

export const ACES_EMPLOYEE_TEMPLATE_CSV = `Full_Name,Email,Domain,Role_Title,Skills,Credentials,Experience_Years,Location,Availability,Hourly_Rate,Phone,LinkedIn_URL,Portfolio_URL,Resume_URL,Resume_Text,Notes
Dr. Clarisse Mendoza MD,clarisse@acesintelligence.xyz,Clinical & Healthcare AI,Senior Clinical AI Safety Reviewer,"SOAP Note QA; Medical VLM Reasoning; Clinical Hallucination Audits","PRC-Licensed MD, Internal Medicine",7,"Manila, PH",available,$42/hr,+63 917 555 0142,https://linkedin.com/in/dr-clarisse-mendoza-md,,,"PRC-licensed physician with 5 yrs Internal Medicine residency and 2 yrs clinical LLM/VLM safety evaluation. Former part-time college barista (omit for medical projects).",Ready for clinical AI pods
Atty. Rafael Navarro JD,rafael@acesintelligence.xyz,Legal & Compliance AI,Lead Legal AI Specialist,"Contract Redlining Evals; Citation Grounding; Regulatory Red-Teaming","Philippine Bar Attorney, CIPP/US",6,"Makati, PH",available,$45/hr,+63 917 555 0198,https://linkedin.com/in/atty-rafael-navarro,,,"Bar-admitted corporate & tech counsel with 180+ SaaS MSAs negotiated and 3200+ AI legal memos audited for citation accuracy.",Ready for legal AI projects
Camille Bautista,camille@acesintelligence.xyz,Voice & Speech AI,Speech QA & Audio Eval Lead,"MOS/CMOS Evals; Taglish Code-Switching; Turn-Taking Latency QA","BA Linguistics (Cum Laude)",5,"Quezon City, PH",on_project,$28/hr,+63 918 555 0211,https://linkedin.com/in/camille-bautista-speech,,,"Linguist directing overnight MOS/CMOS speech benchmarks and multi-speaker ASR diarization QA.",Currently on VoxSEA sprint
Marco Villanueva,marco@acesintelligence.xyz,Multimodal VLM & Robotics,Multimodal Data Ops Engineer,"30fps Egocentric Video QA; GUI Trajectories; Chart OCR Grounding","BS Computer Engineering",4,"Cebu City, PH",available,$32/hr,+63 917 555 0377,https://linkedin.com/in/marco-villanueva-vlm,https://github.com/marcov-dataops,,"Computer Engineering graduate building Python JSONL pipelines and 30fps robotics manipulation QA.",Strong robotics/VLM fit`;

export interface EmployeeCsvRowInput {
  full_name: string;
  email?: string;
  domain?: string;
  role_title?: string;
  skills?: string;
  credentials?: string;
  experience_years?: string | number | null;
  location?: string;
  availability?: string;
  hourly_rate?: string;
  phone?: string;
  linkedin_url?: string;
  portfolio_url?: string;
  resume_url?: string;
  resume_text?: string;
  notes?: string;
}

export interface EmployeeColumnMap {
  full_name: number;
  email: number;
  domain: number;
  role_title: number;
  skills: number;
  credentials: number;
  experience_years: number;
  location: number;
  availability: number;
  hourly_rate: number;
  phone: number;
  linkedin_url: number;
  portfolio_url: number;
  resume_url: number;
  resume_text: number;
  notes: number;
}

export const EMPTY_EMPLOYEE_COL_MAP: EmployeeColumnMap = {
  full_name: -1,
  email: -1,
  domain: -1,
  role_title: -1,
  skills: -1,
  credentials: -1,
  experience_years: -1,
  location: -1,
  availability: -1,
  hourly_rate: -1,
  phone: -1,
  linkedin_url: -1,
  portfolio_url: -1,
  resume_url: -1,
  resume_text: -1,
  notes: -1,
};

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function detectEmployeeCsvColumns(headers: string[]): EmployeeColumnMap {
  const norm = headers.map(normalizeHeaderKey);

  const findExactOrIncludes = (exact: string[], partial: string[]): number => {
    const exactIdx = norm.findIndex((h) => exact.includes(h));
    if (exactIdx >= 0) return exactIdx;
    return norm.findIndex((h) => partial.some((p) => h.includes(p)));
  };

  return {
    full_name: findExactOrIncludes(
      ['fullname', 'name', 'employeename', 'employee', 'candidate', 'specialist'],
      ['fullname', 'employeename', 'name']
    ),
    email: findExactOrIncludes(['email', 'workemail', 'emailaddress', 'mail'], ['email']),
    domain: findExactOrIncludes(
      ['domain', 'vertical', 'specialization', 'expertise', 'practice', 'pillar', 'track'],
      ['domain', 'vertical', 'specializ', 'expertise']
    ),
    role_title: findExactOrIncludes(
      ['roletitle', 'role', 'title', 'position', 'jobtitle'],
      ['role', 'title', 'position']
    ),
    skills: findExactOrIncludes(
      ['skills', 'skill', 'tags', 'competencies', 'capabilities'],
      ['skill', 'competenc', 'tag']
    ),
    credentials: findExactOrIncludes(
      ['credentials', 'credential', 'licenses', 'license', 'certifications', 'education'],
      ['credential', 'licens', 'certif']
    ),
    experience_years: findExactOrIncludes(
      ['experienceyears', 'yearsexperience', 'years', 'yoe', 'experience'],
      ['years', 'yoe']
    ),
    location: findExactOrIncludes(
      ['location', 'city', 'region', 'timezone', 'country', 'hq'],
      ['location', 'timezone', 'city']
    ),
    availability: findExactOrIncludes(
      ['availability', 'status', 'state', 'benchstatus'],
      ['avail', 'status']
    ),
    hourly_rate: findExactOrIncludes(
      ['hourlyrate', 'rate', 'compensation', 'payrate'],
      ['rate']
    ),
    phone: findExactOrIncludes(['phone', 'phonenumber', 'mobile', 'whatsapp'], ['phone', 'mobile']),
    linkedin_url: findExactOrIncludes(['linkedinurl', 'linkedin'], ['linkedin']),
    portfolio_url: findExactOrIncludes(
      ['portfoliourl', 'portfolio', 'github', 'website'],
      ['portfolio', 'github']
    ),
    resume_url: findExactOrIncludes(
      ['resumeurl', 'cvurl', 'resumelink', 'cvlink', 'docurl'],
      ['resumeurl', 'cvurl', 'resumelink']
    ),
    resume_text: findExactOrIncludes(
      ['resumetext', 'resume', 'cv', 'cvtext', 'bio', 'background', 'profile'],
      ['resumetext', 'resume', 'cv', 'bio']
    ),
    notes: findExactOrIncludes(['notes', 'note', 'comments', 'summary'], ['note', 'comment']),
  };
}

export function parseSkillsList(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : raw.split(/[,;|/\n]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = String(item).trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function normalizeAvailability(raw?: string | null): EmployeeAvailability {
  const clean = (raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (clean === 'available' || clean === 'open' || clean === 'bench' || clean === 'ready') {
    return 'available';
  }
  if (clean === 'assigned' || clean === 'allocated' || clean === 'booked') {
    return 'assigned';
  }
  if (clean === 'on_project' || clean === 'active_project' || clean === 'busy' || clean === 'deployed') {
    return 'on_project';
  }
  if (clean === 'inactive' || clean === 'archived' || clean === 'offboarded' || clean === 'unavailable') {
    return 'inactive';
  }
  return 'available';
}

export function parseExperienceYears(raw?: string | number | null): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  const s = (raw || '').trim();
  if (!s) return null;
  const match = s.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseDelimitedText(text: string, delimiter: string): string[][] {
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
    } else if (ch === delimiter) {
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
  return rows;
}

const DEFAULT_POSITIONAL_HEADERS = [
  'Full_Name',
  'Email',
  'Domain',
  'Role_Title',
  'Skills',
  'Resume_Text',
];

function looksLikeDataRowNotHeader(cells: string[]): boolean {
  if (cells.length === 0) return false;
  const joined = cells.join(' ').toLowerCase();
  const hasEmail = cells.some((c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.trim()));
  const hasHeaderWord =
    /\b(full_?name|name|email|domain|role|title|skills|resume|availability)\b/.test(joined);
  if (hasEmail && !hasHeaderWord) return true;
  return !hasHeaderWord && cells.length >= 2;
}

export function parsePastedEmployeeTable(rawText: string): {
  headers: string[];
  rows: string[][];
} {
  const clean = rawText.replace(/^\uFEFF/, '').trim();
  if (!clean) return { headers: [], rows: [] };

  const firstLine = clean.split(/\r?\n/)[0] || '';
  const hasTabs = firstLine.includes('\t');

  if (hasTabs) {
    const allRows = parseDelimitedText(clean, '\t');
    if (allRows.length === 0) return { headers: [], rows: [] };
    if (looksLikeDataRowNotHeader(allRows[0])) {
      const colCount = Math.max(...allRows.map((r) => r.length));
      const isEmailOnlyList = colCount === 1 && allRows.some((r) => (r[0] || '').includes('@'));
      const headers = isEmailOnlyList
        ? ['Email']
        : Array.from({ length: colCount }, (_, i) =>
            DEFAULT_POSITIONAL_HEADERS[i] || `Column_${i + 1}`
          );
      return { headers, rows: allRows };
    }
    const [headers, ...rows] = allRows;
    return { headers, rows };
  }

  const parsed = parseCsv(clean);
  if (parsed.headers.length === 0) return { headers: [], rows: [] };
  if (looksLikeDataRowNotHeader(parsed.headers)) {
    const allRows = [parsed.headers, ...parsed.rows];
    const colCount = Math.max(...allRows.map((r) => r.length));
    const isEmailOnlyList = colCount === 1 && allRows.some((r) => (r[0] || '').includes('@'));
    const headers = isEmailOnlyList
      ? ['Email']
      : Array.from({ length: colCount }, (_, i) =>
          DEFAULT_POSITIONAL_HEADERS[i] || `Column_${i + 1}`
        );
    return { headers, rows: allRows };
  }
  return parsed;
}

export function buildEmployeeRowsFromParsed(
  rows: string[][],
  colMap: EmployeeColumnMap
): EmployeeCsvRowInput[] {
  const get = (row: string[], idx: number): string =>
    idx >= 0 && idx < row.length ? (row[idx] || '').trim() : '';

  return rows
    .map((row): EmployeeCsvRowInput | null => {
      const rawFullName = get(row, colMap.full_name);
      const rawEmail = get(row, colMap.email);
      if (!rawFullName && !rawEmail) return null;

      const emailSource = rawEmail || (rawFullName.includes('@') ? rawFullName : '');
      const parsedEmail = emailSource ? parseEmailProfileInput(emailSource) : null;
      const email = parsedEmail?.email || normalizeEmail(rawEmail);
      const cleanName = rawFullName && !rawFullName.includes('@') ? rawFullName : '';
      const full_name =
        cleanName ||
        parsedEmail?.explicitDisplayName ||
        parsedEmail?.derivedName ||
        (email ? email.split('@')[0] : '');

      return {
        full_name,
        email,
        domain: get(row, colMap.domain),
        role_title: get(row, colMap.role_title),
        skills: get(row, colMap.skills),
        credentials: get(row, colMap.credentials),
        experience_years: get(row, colMap.experience_years),
        location: get(row, colMap.location),
        availability: get(row, colMap.availability),
        hourly_rate: get(row, colMap.hourly_rate),
        phone: get(row, colMap.phone),
        linkedin_url: get(row, colMap.linkedin_url),
        portfolio_url: get(row, colMap.portfolio_url),
        resume_url: get(row, colMap.resume_url),
        resume_text: get(row, colMap.resume_text),
        notes: get(row, colMap.notes),
      };
    })
    .filter((item): item is EmployeeCsvRowInput => Boolean(item));
}
