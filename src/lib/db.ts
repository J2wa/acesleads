import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  normalizeDomain,
  normalizeEmail,
  todayIsoDate,
  toSupabaseLegacyServiceLine,
} from './constants';
import { normalizeGeminiModel } from './gemini';
import {
  createDefaultAcesCompanyProfile,
  createDefaultResumeProjects,
  createSeedData,
  type LocalDbSchema,
} from './seed-data';
import {
  embedOutreachMetaInBody,
  hydrateOutreachLog,
} from './outreach-meta';
import {
  embedSourceEvidenceInNotes,
  hydrateCompanySourceEvidence,
  stripSourceEvidenceFromNotes,
} from './source-evidence';
import { getSupabaseAdmin, hasSupabaseServiceRole, isSupabaseConfigured } from './supabase';
import type {
  AcesCompanyProfile,
  AcesKnowledgeEntry,
  Company,
  CompanyContactSearchResult,
  CompanyOfferFitCheck,
  CompanyIntelProfile,
  Contact,
  CsvImportRecord,
  DiscoveryAlert,
  DiscoveryMatch,
  EmployeeAvailability,
  EmployeeCertification,
  EmployeeEducation,
  EmployeeLanguage,
  EmployeeRecord,
  EmployeeWorkExperience,
  FollowUpSequence,
  InboundEmail,
  LeadDecisionScore,
  Opportunity,
  OutreachLog,
  OutreachTemplate,
  PartnerRecord,
  ProjectResumeRecord,
  ReplyClassificationResult,
  ResumeBatchRun,
  ResumeContactVisibility,
  ResumeProject,
  Role,
  SafeWorkspaceSettings,
  SavedAcesDocument,
  SavedOutreachDraftIntel,
  TailoredResumeVersion,
  TeamCvRecord,
  TeamMember,
  WorkspaceSettings,
} from './types';

const DATA_DIR = path.join(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'acesleads-db.json');

function genId(): string {
  return crypto.randomUUID();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toUuidOrNull(value?: string | null): string | null {
  const trimmed = (value || '').trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

let seedingProjectsPromise: Promise<ResumeProject[]> | null = null;

const DEFAULT_CONTACT_VISIBILITY: ResumeContactVisibility = {
  show_email: true,
  show_phone: false,
  show_location: true,
  show_linkedin: true,
  show_portfolio: true,
};

function hydrateContactVisibility(
  raw?: Partial<ResumeContactVisibility> | null
): ResumeContactVisibility {
  return {
    show_email: raw?.show_email !== undefined ? Boolean(raw.show_email) : DEFAULT_CONTACT_VISIBILITY.show_email,
    show_phone: raw?.show_phone !== undefined ? Boolean(raw.show_phone) : DEFAULT_CONTACT_VISIBILITY.show_phone,
    show_location: raw?.show_location !== undefined ? Boolean(raw.show_location) : DEFAULT_CONTACT_VISIBILITY.show_location,
    show_linkedin: raw?.show_linkedin !== undefined ? Boolean(raw.show_linkedin) : DEFAULT_CONTACT_VISIBILITY.show_linkedin,
    show_portfolio: raw?.show_portfolio !== undefined ? Boolean(raw.show_portfolio) : DEFAULT_CONTACT_VISIBILITY.show_portfolio,
  };
}

function hydrateAcesCompanyProfile(
  raw?: Partial<AcesCompanyProfile> | null
): AcesCompanyProfile {
  const base = createDefaultAcesCompanyProfile();
  if (!raw) return base;
  return {
    ...base,
    ...raw,
    id: 1,
    company_name: (raw.company_name ?? base.company_name).trim() || base.company_name,
    legal_entity_name: (raw.legal_entity_name ?? base.legal_entity_name).trim(),
    tagline: (raw.tagline ?? base.tagline).trim(),
    website: (raw.website ?? base.website).trim(),
    contact_email: (raw.contact_email ?? base.contact_email).trim(),
    hq_location: (raw.hq_location ?? base.hq_location).trim(),
    founded_year: (raw.founded_year ?? base.founded_year).trim(),
    founder_leadership: (raw.founder_leadership ?? base.founder_leadership).trim(),
    company_overview: raw.company_overview ?? base.company_overview,
    core_pillars: raw.core_pillars ?? base.core_pillars,
    flagship_offers_sla: raw.flagship_offers_sla ?? base.flagship_offers_sla,
    pricing_and_commercials: raw.pricing_and_commercials ?? base.pricing_and_commercials,
    security_and_compliance: raw.security_and_compliance ?? base.security_and_compliance,
    case_studies_and_proof: raw.case_studies_and_proof ?? base.case_studies_and_proof,
    legal_and_billing_details: raw.legal_and_billing_details ?? base.legal_and_billing_details,
    knowledge_entries: Array.isArray(raw.knowledge_entries)
      ? (raw.knowledge_entries as AcesKnowledgeEntry[])
      : base.knowledge_entries,
    saved_documents: Array.isArray(raw.saved_documents)
      ? (raw.saved_documents as SavedAcesDocument[])
      : [],
    updated_at: raw.updated_at || base.updated_at,
  };
}

function hydrateEmployeeRecord(raw: Partial<EmployeeRecord> & { id: string }): EmployeeRecord {
  const validAvail: EmployeeAvailability[] = ['available', 'assigned', 'on_project', 'inactive'];
  const availability: EmployeeAvailability = validAvail.includes(
    raw.availability as EmployeeAvailability
  )
    ? (raw.availability as EmployeeAvailability)
    : 'available';

  const expRaw = raw.experience_years;
  const expNum =
    typeof expRaw === 'number' && Number.isFinite(expRaw)
      ? expRaw
      : typeof expRaw === 'string' && String(expRaw).trim() && Number.isFinite(Number(expRaw))
        ? Number(expRaw)
        : null;

  const fullName = (raw.full_name || 'Unnamed Employee').trim();
  const createdAt = raw.created_at || new Date().toISOString();
  const updatedAt = raw.updated_at || createdAt;

  return {
    id: raw.id,
    full_name: fullName,
    preferred_resume_name: (raw.preferred_resume_name || fullName).trim(),
    team_member_id: raw.team_member_id ?? null,
    email: normalizeEmail(raw.email),
    domain: (raw.domain || '').trim(),
    role_title: (raw.role_title || '').trim(),
    skills: Array.isArray(raw.skills)
      ? raw.skills.map((s) => String(s).trim()).filter(Boolean)
      : [],
    credentials: (raw.credentials || '').trim(),
    experience_years: expNum,
    location: (raw.location || '').trim(),
    availability,
    hourly_rate: (raw.hourly_rate || '').trim(),
    phone: (raw.phone || '').trim(),
    linkedin_url: (raw.linkedin_url || '').trim(),
    portfolio_url: (raw.portfolio_url || '').trim(),
    contact_visibility: hydrateContactVisibility(raw.contact_visibility),
    work_experiences: Array.isArray(raw.work_experiences)
      ? (raw.work_experiences as EmployeeWorkExperience[]).map((w) => ({
          ...w,
          confirmed: w.confirmed !== false,
          highlights: Array.isArray(w.highlights) ? w.highlights : [],
          tools_used: Array.isArray(w.tools_used) ? w.tools_used : [],
          languages_used: Array.isArray(w.languages_used) ? w.languages_used : [],
          project_categories: Array.isArray(w.project_categories) ? w.project_categories : [],
        }))
      : [],
    education: Array.isArray(raw.education)
      ? (raw.education as EmployeeEducation[])
      : [],
    languages: Array.isArray(raw.languages)
      ? (raw.languages as EmployeeLanguage[])
      : [],
    tools: Array.isArray(raw.tools)
      ? raw.tools.map((t) => String(t).trim()).filter(Boolean)
      : [],
    certifications: Array.isArray(raw.certifications)
      ? (raw.certifications as EmployeeCertification[])
      : [],
    resume_text: raw.resume_text || '',
    resume_filename: (raw.resume_filename || '').trim(),
    resume_url: (raw.resume_url || '').trim(),
    tailored_resumes: Array.isArray(raw.tailored_resumes)
      ? (raw.tailored_resumes as TailoredResumeVersion[])
      : [],
    notes: raw.notes || '',
    profile_updated_at: raw.profile_updated_at || updatedAt,
    created_by: raw.created_by ?? null,
    created_at: createdAt,
    updated_at: updatedAt,
  };
}

function readLocalDb(): LocalDbSchema {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const seed = createSeedData();
      fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), 'utf8');
      return seed;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw) as LocalDbSchema;
  } catch {
    return createSeedData();
  }
}

function writeLocalDb(data: LocalDbSchema): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // Serverless read-only fallback if deployed without Supabase
  }
}

function maskApiKey(key?: string | null): string {
  if (!key || key.length < 8) return '';
  return `${key.slice(0, 6)}••••${key.slice(-4)}`;
}

function resolveKeyInfo(wsVal?: string | null, envVal?: string | null) {
  const ws = (wsVal || '').trim();
  const env = (envVal || '').trim();
  const effective = ws || env;
  const source: 'workspace' | 'env' | 'none' = ws ? 'workspace' : env ? 'env' : 'none';
  return {
    has: Boolean(effective),
    source,
    preview: maskApiKey(effective),
  };
}

export function toSafeSettings(settings: WorkspaceSettings): SafeWorkspaceSettings {
  const gemini = resolveKeyInfo(settings.gemini_api_key, process.env.GEMINI_API_KEY);
  const meta = resolveKeyInfo(settings.meta_access_token, process.env.META_ACCESS_TOKEN);
  const apify = resolveKeyInfo(settings.apify_api_key, process.env.APIFY_API_TOKEN);
  const firecrawl = resolveKeyInfo(settings.firecrawl_api_key, process.env.FIRECRAWL_API_KEY);
  const inboundSecret = resolveKeyInfo(
    settings.inbound_mail_secret,
    process.env.INBOUND_MAIL_SECRET
  );

  return {
    id: settings.id,
    gemini_model: normalizeGeminiModel(settings.gemini_model || process.env.GEMINI_MODEL),
    stale_stage_days: settings.stale_stage_days || 10,
    allowed_domain: settings.allowed_domain || process.env.ALLOWED_EMAIL_DOMAIN || 'acesintelligence.xyz',
    updated_by: settings.updated_by,
    updated_at: settings.updated_at,
    has_gemini_key: gemini.has,
    gemini_key_source: gemini.source,
    gemini_key_preview: gemini.preview,
    has_meta_token: meta.has,
    meta_token_source: meta.source,
    meta_token_preview: meta.preview,
    meta_ig_business_id: (settings.meta_ig_business_id || process.env.META_IG_BUSINESS_ID || '').trim(),
    has_apify_key: apify.has,
    apify_key_source: apify.source,
    apify_key_preview: apify.preview,
    has_firecrawl_key: firecrawl.has,
    firecrawl_key_source: firecrawl.source,
    firecrawl_key_preview: firecrawl.preview,
    has_inbound_mail_secret: inboundSecret.has,
    inbound_mail_secret_source: inboundSecret.source,
    inbound_mail_secret_preview: inboundSecret.preview,
    shared_keys_persisted: hasSupabaseServiceRole(),
  };
}

export const db = {
  getStorageMode(): 'supabase' | 'local' {
    return isSupabaseConfigured() ? 'supabase' : 'local';
  },

  // ---------------- TEAM MEMBERS ----------------
  async listTeamMembers(): Promise<TeamMember[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('team_members')
        .select('*')
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return (data || []) as TeamMember[];
    }
    return readLocalDb().team_members;
  },

  async findTeamMemberByEmail(email: string): Promise<TeamMember | null> {
    const target = normalizeEmail(email);
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('team_members')
        .select('*')
        .ilike('email', target)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as TeamMember | null) || null;
    }
    return readLocalDb().team_members.find((m) => normalizeEmail(m.email) === target) || null;
  },

  async findTeamMemberById(id: string): Promise<TeamMember | null> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('team_members')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as TeamMember | null) || null;
    }
    return readLocalDb().team_members.find((m) => m.id === id) || null;
  },

  async upsertTeamMember(input: {
    email: string;
    full_name: string;
    role: Role;
    title?: string;
    active?: boolean;
    auth_user_id?: string | null;
    invited_by?: string | null;
    touch_login?: boolean;
  }): Promise<TeamMember> {
    const email = normalizeEmail(input.email);
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();

    if (sb) {
      const existing = await this.findTeamMemberByEmail(email);
      if (existing) {
        const patch: Record<string, unknown> = {
          full_name: input.full_name || existing.full_name,
          role: input.role || existing.role,
          title: input.title !== undefined ? input.title : existing.title,
          active: input.active !== undefined ? input.active : existing.active,
        };
        if (input.auth_user_id) patch.auth_user_id = input.auth_user_id;
        if (input.touch_login) patch.last_login_at = now;
        const { data, error } = await sb
          .from('team_members')
          .update(patch)
          .eq('id', existing.id)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        return data as TeamMember;
      }
      const { data, error } = await sb
        .from('team_members')
        .insert({
          email,
          full_name: input.full_name,
          role: input.role,
          title: input.title || '',
          active: input.active ?? true,
          auth_user_id: input.auth_user_id || null,
          invited_by: input.invited_by || null,
          last_login_at: input.touch_login ? now : null,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data as TeamMember;
    }

    const store = readLocalDb();
    const idx = store.team_members.findIndex((m) => normalizeEmail(m.email) === email);
    if (idx >= 0) {
      const prev = store.team_members[idx];
      const updated: TeamMember = {
        ...prev,
        full_name: input.full_name || prev.full_name,
        role: input.role || prev.role,
        title: input.title !== undefined ? input.title : prev.title,
        active: input.active !== undefined ? input.active : prev.active,
        auth_user_id: input.auth_user_id ?? prev.auth_user_id,
        last_login_at: input.touch_login ? now : prev.last_login_at,
      };
      store.team_members[idx] = updated;
      writeLocalDb(store);
      return updated;
    }
    const created: TeamMember = {
      id: genId(),
      email,
      full_name: input.full_name,
      role: input.role,
      title: input.title || '',
      active: input.active ?? true,
      auth_user_id: input.auth_user_id || null,
      invited_by: input.invited_by || null,
      last_login_at: input.touch_login ? now : null,
      created_at: now,
    };
    store.team_members.push(created);
    writeLocalDb(store);
    return created;
  },

  async updateTeamMember(
    id: string,
    patch: Partial<Pick<TeamMember, 'full_name' | 'role' | 'title' | 'active' | 'last_login_at'>>
  ): Promise<TeamMember> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('team_members')
        .update(patch)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data as TeamMember;
    }
    const store = readLocalDb();
    const idx = store.team_members.findIndex((m) => m.id === id);
    if (idx < 0) throw new Error('Team member not found');
    store.team_members[idx] = { ...store.team_members[idx], ...patch };
    writeLocalDb(store);
    return store.team_members[idx];
  },

  // ---------------- COMPANIES ----------------
  async listCompanies(): Promise<Company[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('companies')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) throw new Error(error.message);
      return ((data || []) as Company[]).map(hydrateCompanySourceEvidence);
    }
    return readLocalDb()
      .companies.map(hydrateCompanySourceEvidence)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async findCompanyByDomain(domain: string): Promise<Company | null> {
    const clean = normalizeDomain(domain);
    if (!clean) return null;
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('companies')
        .select('*')
        .ilike('domain', clean)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ? hydrateCompanySourceEvidence(data as Company) : null;
    }
    const found =
      readLocalDb().companies.find((c) => normalizeDomain(c.domain) === clean) || null;
    return found ? hydrateCompanySourceEvidence(found) : null;
  },

  async createCompany(
    input: Omit<Company, 'id' | 'created_at' | 'updated_at'>
  ): Promise<Company> {
    const domain = normalizeDomain(input.domain || input.website);
    const now = new Date().toISOString();
    const priority: Company['priority'] = input.priority || '';
    const sourcePostTitle = (input.source_post_title || '').trim();
    const sourcePostExcerpt = (input.source_post_excerpt || '').trim();
    const sourcePostedAt = (input.source_posted_at || '').trim();
    const cleanNotes = stripSourceEvidenceFromNotes(input.notes);

    const payload = {
      ...input,
      domain: domain || null,
      website: input.website || (domain ? `https://${domain}` : ''),
      source_post_title: sourcePostTitle,
      source_post_excerpt: sourcePostExcerpt,
      source_posted_at: sourcePostedAt,
      date_found: input.date_found || todayIsoDate(),
      service_fit: Array.isArray(input.service_fit) ? input.service_fit : [],
      fit_tier: input.fit_tier || 'medium',
      priority,
      recent_funding: input.recent_funding || '',
      funding_date: input.funding_date || '',
      outreach_wave: input.outreach_wave || '',
      notes: cleanNotes,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('companies')
        .insert(payload)
        .select('*')
        .single();
      if (!error) return hydrateCompanySourceEvidence(data as Company);

      // Graceful fallback if optional migration columns (002/003/004/008) are not yet applied in Supabase
      if (/column|schema cache/i.test(error.message)) {
        const notesWithEvidence = embedSourceEvidenceInNotes(cleanNotes, {
          source_post_title: sourcePostTitle,
          source_post_excerpt: sourcePostExcerpt,
          source_posted_at: sourcePostedAt,
          x_url: (input.x_url || '').trim(),
        });

        // First try keeping 002/003 columns (priority, funding, IG/FB URLs) while embedding 004/008 evidence in notes
        const withoutOptional: Record<string, unknown> = {
          ...payload,
          notes: notesWithEvidence,
        };
        delete withoutOptional.source_post_title;
        delete withoutOptional.source_post_excerpt;
        delete withoutOptional.source_posted_at;
        delete withoutOptional.x_url;

        const retry003 = await sb.from('companies').insert(withoutOptional).select('*').single();
        if (!retry003.error) {
          return hydrateCompanySourceEvidence(retry003.data as Company);
        }

        // If 002/003 columns are also missing, fall back to base schema + embedded evidence
        const legacyPayload = {
          name: payload.name,
          website: payload.website,
          domain: payload.domain,
          industry: payload.industry,
          region: payload.region,
          company_size: payload.company_size,
          source: payload.source,
          source_url: payload.source_url,
          date_found: payload.date_found,
          buying_signal: payload.buying_signal,
          proposed_pitch: payload.proposed_pitch,
          service_fit: payload.service_fit,
          fit_tier: payload.fit_tier,
          owner_id: payload.owner_id,
          notes: notesWithEvidence,
          created_by: payload.created_by,
        };
        const retry = await sb.from('companies').insert(legacyPayload).select('*').single();
        if (retry.error) throw new Error(retry.error.message);
        return hydrateCompanySourceEvidence(retry.data as Company);
      }
      throw new Error(error.message);
    }

    const store = readLocalDb();
    if (domain && store.companies.some((c) => normalizeDomain(c.domain) === domain)) {
      throw new Error(`Duplicate domain: ${domain} already exists.`);
    }
    const created: Company = {
      ...input,
      id: genId(),
      domain,
      website: payload.website,
      source_post_title: sourcePostTitle,
      source_post_excerpt: sourcePostExcerpt,
      source_posted_at: sourcePostedAt,
      date_found: payload.date_found,
      service_fit: payload.service_fit,
      fit_tier: payload.fit_tier,
      priority,
      recent_funding: payload.recent_funding,
      funding_date: payload.funding_date,
      outreach_wave: payload.outreach_wave,
      x_url: (input.x_url || '').trim(),
      notes: cleanNotes,
      created_at: now,
      updated_at: now,
    };
    store.companies.unshift(created);
    writeLocalDb(store);
    return hydrateCompanySourceEvidence(created);
  },

  async updateCompany(id: string, patch: Partial<Company>): Promise<Company> {
    const now = new Date().toISOString();
    const cleanPatch: Record<string, unknown> = { ...patch, updated_at: now };
    if (patch.website !== undefined || patch.domain !== undefined) {
      const d = normalizeDomain(patch.domain || patch.website);
      cleanPatch.domain = d || null;
    }
    if (patch.notes !== undefined) {
      cleanPatch.notes = stripSourceEvidenceFromNotes(patch.notes);
    }
    delete cleanPatch.id;
    delete cleanPatch.created_at;

    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('companies')
        .update(cleanPatch)
        .eq('id', id)
        .select('*')
        .single();
      if (!error) return hydrateCompanySourceEvidence(data as Company);

      if (/column|schema cache/i.test(error.message)) {
        const existingRes = await sb.from('companies').select('*').eq('id', id).maybeSingle();
        const existingHydrated = existingRes.data
          ? hydrateCompanySourceEvidence(existingRes.data as Company)
          : null;

        const nextNotes = embedSourceEvidenceInNotes(
          patch.notes !== undefined ? patch.notes : existingHydrated?.notes || '',
          {
            source_post_title:
              patch.source_post_title !== undefined
                ? patch.source_post_title
                : existingHydrated?.source_post_title,
            source_post_excerpt:
              patch.source_post_excerpt !== undefined
                ? patch.source_post_excerpt
                : existingHydrated?.source_post_excerpt,
            source_posted_at:
              patch.source_posted_at !== undefined
                ? patch.source_posted_at
                : existingHydrated?.source_posted_at,
            x_url: patch.x_url !== undefined ? patch.x_url : existingHydrated?.x_url,
          }
        );

        const fallbackPatch: Record<string, unknown> = {
          ...cleanPatch,
          notes: nextNotes,
        };
        delete fallbackPatch.source_post_title;
        delete fallbackPatch.source_post_excerpt;
        delete fallbackPatch.source_posted_at;
        delete fallbackPatch.x_url;

        const retry = await sb
          .from('companies')
          .update(fallbackPatch)
          .eq('id', id)
          .select('*')
          .single();
        if (retry.error) throw new Error(retry.error.message);
        return hydrateCompanySourceEvidence(retry.data as Company);
      }
      throw new Error(error.message);
    }

    const store = readLocalDb();
    const idx = store.companies.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error('Company not found');
    const updated: Company = {
      ...store.companies[idx],
      ...patch,
      notes:
        patch.notes !== undefined
          ? stripSourceEvidenceFromNotes(patch.notes)
          : store.companies[idx].notes,
      domain:
        patch.domain !== undefined || patch.website !== undefined
          ? normalizeDomain(patch.domain || patch.website)
          : store.companies[idx].domain,
      updated_at: now,
    };
    store.companies[idx] = updated;
    writeLocalDb(store);
    return hydrateCompanySourceEvidence(updated);
  },

  async deleteCompany(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb.from('companies').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const store = readLocalDb();
    store.companies = store.companies.filter((c) => c.id !== id);
    store.contacts = store.contacts.filter((ct) => ct.company_id !== id);
    store.opportunities = store.opportunities.filter((o) => o.company_id !== id);
    store.outreach_logs = store.outreach_logs.filter((l) => l.company_id !== id);
    if (store.company_intel && store.company_intel[id]) {
      delete store.company_intel[id];
    }
    writeLocalDb(store);
  },

  async deleteCompaniesBatch(ids: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb.from('companies').delete().in('id', uniqueIds);
      if (error) throw new Error(error.message);
      return uniqueIds.length;
    }
    const idSet = new Set(uniqueIds);
    const store = readLocalDb();
    const before = store.companies.length;
    store.companies = store.companies.filter((c) => !idSet.has(c.id));
    store.contacts = store.contacts.filter((ct) => !idSet.has(ct.company_id));
    store.opportunities = store.opportunities.filter((o) => !idSet.has(o.company_id));
    store.outreach_logs = store.outreach_logs.filter((l) => !idSet.has(l.company_id));
    if (store.company_intel) {
      for (const id of uniqueIds) delete store.company_intel[id];
    }
    writeLocalDb(store);
    return before - store.companies.length;
  },

  async assignCompaniesBatch(
    ids: string[],
    ownerId: string | null,
    includeOpportunities = true
  ): Promise<{ updatedCompanies: number; updatedOpportunities: number }> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return { updatedCompanies: 0, updatedOpportunities: 0 };
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb
        .from('companies')
        .update({ owner_id: ownerId, updated_at: now })
        .in('id', uniqueIds);
      if (error) throw new Error(error.message);

      let updatedOpportunities = 0;
      if (includeOpportunities) {
        const { data: oppRows, error: oppErr } = await sb
          .from('opportunities')
          .update({ owner_id: ownerId, updated_at: now })
          .in('company_id', uniqueIds)
          .select('id');
        if (oppErr) throw new Error(oppErr.message);
        updatedOpportunities = oppRows?.length || 0;
      }
      return { updatedCompanies: uniqueIds.length, updatedOpportunities };
    }

    const idSet = new Set(uniqueIds);
    const store = readLocalDb();
    let updatedCompanies = 0;
    let updatedOpportunities = 0;
    store.companies = store.companies.map((c) => {
      if (!idSet.has(c.id)) return c;
      updatedCompanies++;
      return { ...c, owner_id: ownerId, updated_at: now };
    });
    if (includeOpportunities) {
      store.opportunities = store.opportunities.map((o) => {
        if (!idSet.has(o.company_id)) return o;
        updatedOpportunities++;
        return { ...o, owner_id: ownerId, updated_at: now };
      });
    }
    writeLocalDb(store);
    return { updatedCompanies, updatedOpportunities };
  },

  // ---------------- CONTACTS ----------------
  async listContacts(): Promise<Contact[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('contacts')
        .select('*')
        .order('is_primary', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as Contact[];
    }
    return readLocalDb().contacts;
  },

  async findContactByEmail(email: string): Promise<Contact | null> {
    const clean = normalizeEmail(email);
    if (!clean) return null;
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('contacts')
        .select('*')
        .ilike('email', clean)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as Contact | null) || null;
    }
    return readLocalDb().contacts.find((c) => normalizeEmail(c.email) === clean) || null;
  },

  async createContact(input: Omit<Contact, 'id' | 'created_at'>): Promise<Contact> {
    const now = new Date().toISOString();
    const cleanEmail = normalizeEmail(input.email);
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('contacts')
        .insert({ ...input, email: cleanEmail })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data as Contact;
    }
    const store = readLocalDb();
    const created: Contact = {
      ...input,
      id: genId(),
      email: cleanEmail,
      created_at: now,
    };
    store.contacts.push(created);
    writeLocalDb(store);
    return created;
  },

  async updateContact(id: string, patch: Partial<Contact>): Promise<Contact> {
    const cleanPatch = { ...patch };
    if (cleanPatch.email !== undefined) cleanPatch.email = normalizeEmail(cleanPatch.email);
    delete cleanPatch.id;
    delete cleanPatch.created_at;

    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('contacts')
        .update(cleanPatch)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data as Contact;
    }
    const store = readLocalDb();
    const idx = store.contacts.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error('Contact not found');
    store.contacts[idx] = { ...store.contacts[idx], ...cleanPatch };
    writeLocalDb(store);
    return store.contacts[idx];
  },

  async deleteContact(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb.from('contacts').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const store = readLocalDb();
    store.contacts = store.contacts.filter((c) => c.id !== id);
    writeLocalDb(store);
  },

  // ---------------- OPPORTUNITIES ----------------
  async listOpportunities(): Promise<Opportunity[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('opportunities')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []).map((row) => ({
        ...(row as Opportunity),
        estimated_value: Number((row as Opportunity).estimated_value || 0),
      }));
    }
    return readLocalDb().opportunities.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async findOpportunityById(id: string): Promise<Opportunity | null> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('opportunities')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data
        ? { ...(data as Opportunity), estimated_value: Number((data as Opportunity).estimated_value || 0) }
        : null;
    }
    return readLocalDb().opportunities.find((o) => o.id === id) || null;
  },

  async createOpportunity(
    input: Omit<Opportunity, 'id' | 'created_at' | 'updated_at' | 'stage_entered_at'>
  ): Promise<Opportunity> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      const insertPayload = {
        ...input,
        estimated_value: Number(input.estimated_value || 0),
        stage_entered_at: now,
      };
      let { data, error } = await sb
        .from('opportunities')
        .insert(insertPayload)
        .select('*')
        .single();
      if (error && /check constraint|23514/i.test(`${error.code || ''} ${error.message}`)) {
        const legacyLine = toSupabaseLegacyServiceLine(input.service_line);
        if (legacyLine !== input.service_line) {
          ({ data, error } = await sb
            .from('opportunities')
            .insert({ ...insertPayload, service_line: legacyLine })
            .select('*')
            .single());
        }
      }
      if (error) throw new Error(error.message);
      return {
        ...(data as Opportunity),
        estimated_value: Number((data as Opportunity).estimated_value || 0),
      };
    }
    const store = readLocalDb();
    const created: Opportunity = {
      ...input,
      id: genId(),
      estimated_value: Number(input.estimated_value || 0),
      stage_entered_at: now,
      created_at: now,
      updated_at: now,
    };
    store.opportunities.unshift(created);
    writeLocalDb(store);
    return created;
  },

  async updateOpportunity(id: string, patch: Partial<Opportunity>): Promise<Opportunity> {
    const now = new Date().toISOString();
    const existing = await this.findOpportunityById(id);
    if (!existing) throw new Error('Opportunity not found');

    const nextPatch: Record<string, unknown> = { ...patch, updated_at: now };
    if (patch.stage && patch.stage !== existing.stage) {
      nextPatch.stage_entered_at = now;
    }
    if (patch.estimated_value !== undefined) {
      nextPatch.estimated_value = Number(patch.estimated_value || 0);
    }
    delete nextPatch.id;
    delete nextPatch.created_at;

    const sb = getSupabaseAdmin();
    if (sb) {
      let { data, error } = await sb
        .from('opportunities')
        .update(nextPatch)
        .eq('id', id)
        .select('*')
        .single();
      if (
        error &&
        patch.service_line &&
        /check constraint|23514/i.test(`${error.code || ''} ${error.message}`)
      ) {
        const legacyLine = toSupabaseLegacyServiceLine(patch.service_line);
        if (legacyLine !== patch.service_line) {
          ({ data, error } = await sb
            .from('opportunities')
            .update({ ...nextPatch, service_line: legacyLine })
            .eq('id', id)
            .select('*')
            .single());
        }
      }
      if (error) throw new Error(error.message);
      return {
        ...(data as Opportunity),
        estimated_value: Number((data as Opportunity).estimated_value || 0),
      };
    }

    const store = readLocalDb();
    const idx = store.opportunities.findIndex((o) => o.id === id);
    if (idx < 0) throw new Error('Opportunity not found');
    const updated: Opportunity = {
      ...store.opportunities[idx],
      ...patch,
      estimated_value:
        patch.estimated_value !== undefined
          ? Number(patch.estimated_value || 0)
          : store.opportunities[idx].estimated_value,
      stage_entered_at:
        patch.stage && patch.stage !== existing.stage ? now : store.opportunities[idx].stage_entered_at,
      updated_at: now,
    };
    store.opportunities[idx] = updated;
    writeLocalDb(store);
    return updated;
  },

  async deleteOpportunity(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb.from('opportunities').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const store = readLocalDb();
    store.opportunities = store.opportunities.filter((o) => o.id !== id);
    writeLocalDb(store);
  },

  async assignOpportunitiesBatch(ids: string[], ownerId: string | null): Promise<number> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb
        .from('opportunities')
        .update({ owner_id: ownerId, updated_at: now })
        .in('id', uniqueIds);
      if (error) throw new Error(error.message);
      return uniqueIds.length;
    }
    const idSet = new Set(uniqueIds);
    const store = readLocalDb();
    let count = 0;
    store.opportunities = store.opportunities.map((o) => {
      if (!idSet.has(o.id)) return o;
      count++;
      return { ...o, owner_id: ownerId, updated_at: now };
    });
    writeLocalDb(store);
    return count;
  },

  async deleteOpportunitiesBatch(ids: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb.from('opportunities').delete().in('id', uniqueIds);
      if (error) throw new Error(error.message);
      return uniqueIds.length;
    }
    const idSet = new Set(uniqueIds);
    const store = readLocalDb();
    const before = store.opportunities.length;
    store.opportunities = store.opportunities.filter((o) => !idSet.has(o.id));
    writeLocalDb(store);
    return before - store.opportunities.length;
  },

  // ---------------- OUTREACH LOGS ----------------
  async listOutreachLogs(): Promise<OutreachLog[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('outreach_logs')
        .select('*')
        .order('sent_at', { ascending: false });
      if (error) throw new Error(error.message);
      return ((data || []) as OutreachLog[]).map((l) => hydrateOutreachLog(l));
    }
    return readLocalDb()
      .outreach_logs.map((l) => hydrateOutreachLog(l))
      .sort((a, b) => b.sent_at.localeCompare(a.sent_at));
  },

  async createOutreachLog(input: Omit<OutreachLog, 'id' | 'created_at'>): Promise<OutreachLog> {
    const now = new Date().toISOString();
    const sentAt = input.sent_at || now;
    const bodyWithMeta = embedOutreachMetaInBody(input.body || '', {
      sent_from_email: input.sent_from_email,
      recipient_email: input.recipient_email,
      recipient_emails: input.recipient_emails,
      contact_methods: input.contact_methods,
      is_external: input.is_external,
      external_source: input.external_source,
      is_archived: input.is_archived,
      archive_reason: input.archive_reason,
    });
    const sb = getSupabaseAdmin();
    if (sb) {
      const dbRow = {
        company_id: input.company_id,
        opportunity_id: input.opportunity_id,
        contact_id: input.contact_id,
        logged_by: input.logged_by,
        channel: input.channel,
        subject: input.subject,
        body: bodyWithMeta,
        pitch_summary: input.pitch_summary,
        template_id: input.template_id,
        replied: input.replied,
        reply_status: input.reply_status,
        outcome: input.outcome,
        sent_at: sentAt,
      };
      const { data, error } = await sb
        .from('outreach_logs')
        .insert(dbRow)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return hydrateOutreachLog(data as OutreachLog);
    }
    const store = readLocalDb();
    const created: OutreachLog = hydrateOutreachLog({
      ...input,
      body: bodyWithMeta,
      id: genId(),
      sent_at: sentAt,
      created_at: now,
    });
    store.outreach_logs.unshift(created);
    writeLocalDb(store);
    return created;
  },

  async updateOutreachLog(id: string, patch: Partial<OutreachLog>): Promise<OutreachLog> {
    const cleanPatch = { ...patch };
    delete cleanPatch.id;
    delete cleanPatch.created_at;

    const hasMetaChange =
      cleanPatch.sent_from_email !== undefined ||
      cleanPatch.recipient_email !== undefined ||
      cleanPatch.recipient_emails !== undefined ||
      cleanPatch.contact_methods !== undefined ||
      cleanPatch.is_external !== undefined ||
      cleanPatch.external_source !== undefined ||
      cleanPatch.is_archived !== undefined ||
      cleanPatch.archive_reason !== undefined;

    const sb = getSupabaseAdmin();
    if (sb) {
      const dbPatch: Record<string, unknown> = { ...cleanPatch };
      delete dbPatch.sent_from_email;
      delete dbPatch.recipient_email;
      delete dbPatch.recipient_emails;
      delete dbPatch.contact_methods;
      delete dbPatch.is_external;
      delete dbPatch.external_source;
      delete dbPatch.is_archived;
      delete dbPatch.archive_reason;

      if (hasMetaChange || cleanPatch.body !== undefined) {
        const { data: existing } = await sb
          .from('outreach_logs')
          .select('*')
          .eq('id', id)
          .maybeSingle();
        const prev = existing ? hydrateOutreachLog(existing as OutreachLog) : null;
        const nextBody = cleanPatch.body !== undefined ? cleanPatch.body : prev?.body || '';
        dbPatch.body = embedOutreachMetaInBody(nextBody, {
          sent_from_email:
            cleanPatch.sent_from_email !== undefined
              ? cleanPatch.sent_from_email
              : prev?.sent_from_email,
          recipient_email:
            cleanPatch.recipient_email !== undefined
              ? cleanPatch.recipient_email
              : prev?.recipient_email,
          recipient_emails:
            cleanPatch.recipient_emails !== undefined
              ? cleanPatch.recipient_emails
              : prev?.recipient_emails,
          contact_methods:
            cleanPatch.contact_methods !== undefined
              ? cleanPatch.contact_methods
              : prev?.contact_methods,
          is_external:
            cleanPatch.is_external !== undefined ? cleanPatch.is_external : prev?.is_external,
          external_source:
            cleanPatch.external_source !== undefined
              ? cleanPatch.external_source
              : prev?.external_source,
          is_archived:
            cleanPatch.is_archived !== undefined ? cleanPatch.is_archived : prev?.is_archived,
          archive_reason:
            cleanPatch.archive_reason !== undefined
              ? cleanPatch.archive_reason
              : prev?.archive_reason,
        });
      }

      const { data, error } = await sb
        .from('outreach_logs')
        .update(dbPatch)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return hydrateOutreachLog(data as OutreachLog);
    }
    const store = readLocalDb();
    const idx = store.outreach_logs.findIndex((l) => l.id === id);
    if (idx < 0) throw new Error('Outreach log not found');
    const prev = hydrateOutreachLog(store.outreach_logs[idx]);
    store.outreach_logs[idx] = hydrateOutreachLog({ ...prev, ...cleanPatch });
    writeLocalDb(store);
    return store.outreach_logs[idx];
  },

  async assignOutreachBatch(ids: string[], ownerId: string | null): Promise<number> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb
        .from('outreach_logs')
        .update({ logged_by: ownerId })
        .in('id', uniqueIds);
      if (error) throw new Error(error.message);
      return uniqueIds.length;
    }
    const idSet = new Set(uniqueIds);
    const store = readLocalDb();
    let count = 0;
    store.outreach_logs = store.outreach_logs.map((l) => {
      if (!idSet.has(l.id)) return l;
      count++;
      return { ...l, logged_by: ownerId };
    });
    writeLocalDb(store);
    return count;
  },

  async findOutreachLogById(id: string): Promise<OutreachLog | null> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data } = await sb.from('outreach_logs').select('*').eq('id', id).maybeSingle();
      return data ? hydrateOutreachLog(data as OutreachLog) : null;
    }
    const found = readLocalDb().outreach_logs.find((l) => l.id === id);
    return found ? hydrateOutreachLog(found) : null;
  },

  async deleteOutreachLog(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb.from('outreach_logs').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const store = readLocalDb();
    store.outreach_logs = store.outreach_logs.filter((l) => l.id !== id);
    writeLocalDb(store);
  },

  async deleteOutreachLogsBatch(ids: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb.from('outreach_logs').delete().in('id', uniqueIds);
      if (error) throw new Error(error.message);
      return uniqueIds.length;
    }
    const idSet = new Set(uniqueIds);
    const store = readLocalDb();
    const before = store.outreach_logs.length;
    store.outreach_logs = store.outreach_logs.filter((l) => !idSet.has(l.id));
    writeLocalDb(store);
    return before - store.outreach_logs.length;
  },

  // ---------------- TEMPLATES ----------------
  async listTemplates(): Promise<OutreachTemplate[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('outreach_templates')
        .select('*')
        .order('updated_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as OutreachTemplate[];
    }
    return readLocalDb().outreach_templates;
  },

  async createTemplate(
    input: Omit<OutreachTemplate, 'id' | 'created_at' | 'updated_at'>
  ): Promise<OutreachTemplate> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      let { data, error } = await sb
        .from('outreach_templates')
        .insert(input)
        .select('*')
        .single();
      if (error && /check constraint|23514/i.test(`${error.code || ''} ${error.message}`)) {
        const legacyLine = toSupabaseLegacyServiceLine(input.service_line);
        if (legacyLine !== input.service_line) {
          ({ data, error } = await sb
            .from('outreach_templates')
            .insert({ ...input, service_line: legacyLine })
            .select('*')
            .single());
        }
      }
      if (error) throw new Error(error.message);
      return data as OutreachTemplate;
    }
    const store = readLocalDb();
    const created: OutreachTemplate = {
      ...input,
      id: genId(),
      created_at: now,
      updated_at: now,
    };
    store.outreach_templates.unshift(created);
    writeLocalDb(store);
    return created;
  },

  async updateTemplate(id: string, patch: Partial<OutreachTemplate>): Promise<OutreachTemplate> {
    const now = new Date().toISOString();
    const cleanPatch = { ...patch, updated_at: now };
    delete cleanPatch.id;
    delete cleanPatch.created_at;
    const sb = getSupabaseAdmin();
    if (sb) {
      let { data, error } = await sb
        .from('outreach_templates')
        .update(cleanPatch)
        .eq('id', id)
        .select('*')
        .single();
      if (
        error &&
        patch.service_line &&
        /check constraint|23514/i.test(`${error.code || ''} ${error.message}`)
      ) {
        const legacyLine = toSupabaseLegacyServiceLine(patch.service_line);
        if (legacyLine !== patch.service_line) {
          ({ data, error } = await sb
            .from('outreach_templates')
            .update({ ...cleanPatch, service_line: legacyLine })
            .eq('id', id)
            .select('*')
            .single());
        }
      }
      if (error) throw new Error(error.message);
      return data as OutreachTemplate;
    }
    const store = readLocalDb();
    const idx = store.outreach_templates.findIndex((t) => t.id === id);
    if (idx < 0) throw new Error('Template not found');
    store.outreach_templates[idx] = { ...store.outreach_templates[idx], ...cleanPatch };
    writeLocalDb(store);
    return store.outreach_templates[idx];
  },

  async deleteTemplate(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb.from('outreach_templates').delete().eq('id', id);
      if (error) throw new Error(error.message);
      return;
    }
    const store = readLocalDb();
    store.outreach_templates = store.outreach_templates.filter((t) => t.id !== id);
    writeLocalDb(store);
  },

  // ---------------- DISCOVERY ALERTS & MATCHES ----------------
  async listDiscoveryAlerts(): Promise<DiscoveryAlert[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('discovery_alerts')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as DiscoveryAlert[];
    }
    return readLocalDb().discovery_alerts;
  },

  async createDiscoveryAlert(
    input: Omit<DiscoveryAlert, 'id' | 'created_at' | 'last_run_at'>
  ): Promise<DiscoveryAlert> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      let { data, error } = await sb
        .from('discovery_alerts')
        .insert(input)
        .select('*')
        .single();
      if (error && /check constraint|23514/i.test(`${error.code || ''} ${error.message}`)) {
        const legacyLine = toSupabaseLegacyServiceLine(input.service_line);
        if (legacyLine !== input.service_line) {
          ({ data, error } = await sb
            .from('discovery_alerts')
            .insert({ ...input, service_line: legacyLine })
            .select('*')
            .single());
        }
      }
      if (error) throw new Error(error.message);
      return data as DiscoveryAlert;
    }
    const store = readLocalDb();
    const created: DiscoveryAlert = {
      ...input,
      id: genId(),
      last_run_at: null,
      created_at: now,
    };
    store.discovery_alerts.unshift(created);
    writeLocalDb(store);
    return created;
  },

  async touchDiscoveryAlertRun(id: string): Promise<void> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      await sb.from('discovery_alerts').update({ last_run_at: now }).eq('id', id);
      return;
    }
    const store = readLocalDb();
    const idx = store.discovery_alerts.findIndex((a) => a.id === id);
    if (idx >= 0) {
      store.discovery_alerts[idx].last_run_at = now;
      writeLocalDb(store);
    }
  },

  async deleteDiscoveryAlert(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      await sb.from('discovery_alerts').delete().eq('id', id);
      return;
    }
    const store = readLocalDb();
    store.discovery_alerts = store.discovery_alerts.filter((a) => a.id !== id);
    writeLocalDb(store);
  },

  async listDiscoveryMatches(): Promise<DiscoveryMatch[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('discovery_matches')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data || []) as DiscoveryMatch[];
    }
    return readLocalDb().discovery_matches;
  },

  async createDiscoveryMatch(
    input: Omit<DiscoveryMatch, 'id' | 'created_at'>
  ): Promise<DiscoveryMatch> {
    const now = new Date().toISOString();
    const domain = normalizeDomain(input.domain || input.website);
    const sb = getSupabaseAdmin();
    if (sb) {
      let { data, error } = await sb
        .from('discovery_matches')
        .insert({ ...input, domain })
        .select('*')
        .single();
      if (error && /check constraint|23514/i.test(`${error.code || ''} ${error.message}`)) {
        const legacyLine = toSupabaseLegacyServiceLine(input.service_line);
        if (legacyLine !== input.service_line) {
          ({ data, error } = await sb
            .from('discovery_matches')
            .insert({ ...input, domain, service_line: legacyLine })
            .select('*')
            .single());
        }
      }
      if (error) throw new Error(error.message);
      return data as DiscoveryMatch;
    }
    const store = readLocalDb();
    const created: DiscoveryMatch = {
      ...input,
      id: genId(),
      domain,
      created_at: now,
    };
    store.discovery_matches.unshift(created);
    writeLocalDb(store);
    return created;
  },

  async updateDiscoveryMatch(
    id: string,
    patch: Partial<Pick<DiscoveryMatch, 'status' | 'reviewed_by'>>
  ): Promise<DiscoveryMatch> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('discovery_matches')
        .update(patch)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data as DiscoveryMatch;
    }
    const store = readLocalDb();
    const idx = store.discovery_matches.findIndex((m) => m.id === id);
    if (idx < 0) throw new Error('Discovery match not found');
    store.discovery_matches[idx] = { ...store.discovery_matches[idx], ...patch };
    writeLocalDb(store);
    return store.discovery_matches[idx];
  },

  // ---------------- CSV IMPORTS ----------------
  async listCsvImports(): Promise<CsvImportRecord[]> {
    const internalNames = [
      '__aces_partner_record__',
      '__aces_inbound_email__',
      '__aces_mail_config__',
      '__aces_company_intel__',
      '__aces_employee_record__',
      '__aces_employee_profile_ext__',
      '__aces_company_profile__',
      '__aces_resume_project__',
      '__aces_projects_seeded__',
      '__aces_project_resume__',
      '__aces_resume_batch_run__',
      '__aces_team_cv__',
    ];
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('csv_imports')
        .select('*')
        .not('filename', 'in', `(${internalNames.map((n) => `"${n}"`).join(',')})`)
        .order('created_at', { ascending: false })
        .limit(25);
      if (error) throw new Error(error.message);
      return (data || []) as CsvImportRecord[];
    }
    return readLocalDb().csv_imports.filter((r) => !internalNames.includes(r.filename));
  },

  async createCsvImportRecord(
    input: Omit<CsvImportRecord, 'id' | 'created_at'>
  ): Promise<CsvImportRecord> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from('csv_imports')
        .insert(input)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      return data as CsvImportRecord;
    }
    const store = readLocalDb();
    const created: CsvImportRecord = {
      ...input,
      id: genId(),
      created_at: now,
    };
    store.csv_imports.unshift(created);
    writeLocalDb(store);
    return created;
  },

  // ---------------- PARTNERS (Contracts, Jobs, Rates & Next Actions) ----------------
  async listPartners(): Promise<PartnerRecord[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('partners')
        .select('*')
        .order('updated_at', { ascending: false });
      if (!primary.error) {
        return ((primary.data || []) as PartnerRecord[]).map((p) => ({
          ...p,
          contracts: Array.isArray(p.contracts) ? p.contracts : [],
          jobs: Array.isArray(p.jobs) ? p.jobs : [],
        }));
      }
      // Graceful fallback when migration 005 has not been applied yet: read from csv_imports JSONB rows
      const fallback = await sb
        .from('csv_imports')
        .select('*')
        .eq('filename', '__aces_partner_record__')
        .order('created_at', { ascending: false });
      if (fallback.error) throw new Error(fallback.error.message);
      return (fallback.data || [])
        .map((row) => {
          const rec = (row as { id: string; created_at: string; summary?: Record<string, unknown> })
            .summary as Partial<PartnerRecord> | undefined;
          if (!rec || !rec.partner_name) return null;
          return {
            id: (row as { id: string }).id,
            company_id: rec.company_id ?? null,
            partner_name: rec.partner_name,
            contact_name: rec.contact_name || '',
            contact_email: rec.contact_email || '',
            website: rec.website || '',
            status: rec.status || 'active',
            agreed_rate: rec.agreed_rate || '',
            billing_cycle: rec.billing_cycle || '',
            contracts: Array.isArray(rec.contracts) ? rec.contracts : [],
            jobs: Array.isArray(rec.jobs) ? rec.jobs : [],
            next_action: rec.next_action || '',
            next_action_date: rec.next_action_date ?? null,
            owner_id: rec.owner_id ?? null,
            notes: rec.notes || '',
            created_by: rec.created_by ?? null,
            created_at: rec.created_at || (row as { created_at: string }).created_at,
            updated_at: rec.updated_at || (row as { created_at: string }).created_at,
          } satisfies PartnerRecord;
        })
        .filter((x): x is PartnerRecord => Boolean(x))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }
    return (readLocalDb().partners || []).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async createPartner(
    input: Omit<PartnerRecord, 'id' | 'created_at' | 'updated_at'>
  ): Promise<PartnerRecord> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb.from('partners').insert(input).select('*').single();
      if (!primary.error) {
        return primary.data as PartnerRecord;
      }
      const summaryPayload = {
        ...input,
        created_at: now,
        updated_at: now,
      };
      const fallback = await sb
        .from('csv_imports')
        .insert({
          filename: '__aces_partner_record__',
          imported_by: input.created_by || input.owner_id || null,
          total_rows: input.jobs.length,
          created_count: input.contracts.length,
          duplicate_count: 0,
          error_count: 0,
          summary: summaryPayload,
        })
        .select('*')
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return {
        ...input,
        id: (fallback.data as { id: string }).id,
        created_at: now,
        updated_at: now,
      };
    }
    const store = readLocalDb();
    const created: PartnerRecord = {
      ...input,
      id: genId(),
      created_at: now,
      updated_at: now,
    };
    store.partners = [created, ...(store.partners || [])];
    writeLocalDb(store);
    return created;
  },

  async updatePartner(id: string, patch: Partial<PartnerRecord>): Promise<PartnerRecord> {
    const now = new Date().toISOString();
    const cleanPatch = { ...patch };
    delete cleanPatch.id;
    delete cleanPatch.created_at;
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('partners')
        .update({ ...cleanPatch, updated_at: now })
        .eq('id', id)
        .select('*')
        .single();
      if (!primary.error) {
        return primary.data as PartnerRecord;
      }
      const { data: existing, error: fetchErr } = await sb
        .from('csv_imports')
        .select('*')
        .eq('id', id)
        .eq('filename', '__aces_partner_record__')
        .single();
      if (fetchErr || !existing) throw new Error(fetchErr?.message || 'Partner not found');
      const prev = ((existing as { summary?: Record<string, unknown> }).summary ||
        {}) as Partial<PartnerRecord>;
      const merged: PartnerRecord = {
        id,
        company_id: prev.company_id ?? null,
        partner_name: prev.partner_name || 'Partner',
        contact_name: prev.contact_name || '',
        contact_email: prev.contact_email || '',
        website: prev.website || '',
        status: prev.status || 'active',
        agreed_rate: prev.agreed_rate || '',
        billing_cycle: prev.billing_cycle || '',
        contracts: Array.isArray(prev.contracts) ? prev.contracts : [],
        jobs: Array.isArray(prev.jobs) ? prev.jobs : [],
        next_action: prev.next_action || '',
        next_action_date: prev.next_action_date ?? null,
        owner_id: prev.owner_id ?? null,
        notes: prev.notes || '',
        created_by: prev.created_by ?? null,
        created_at: prev.created_at || (existing as { created_at: string }).created_at,
        ...cleanPatch,
        updated_at: now,
      };
      const { error: updErr } = await sb
        .from('csv_imports')
        .update({
          total_rows: merged.jobs.length,
          created_count: merged.contracts.length,
          summary: merged,
        })
        .eq('id', id);
      if (updErr) throw new Error(updErr.message);
      return merged;
    }
    const store = readLocalDb();
    const list = store.partners || [];
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Partner not found');
    list[idx] = { ...list[idx], ...cleanPatch, updated_at: now };
    store.partners = list;
    writeLocalDb(store);
    return list[idx];
  },

  async deletePartner(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb.from('partners').delete().eq('id', id);
      if (!primary.error) return;
      const fallback = await sb
        .from('csv_imports')
        .delete()
        .eq('id', id)
        .eq('filename', '__aces_partner_record__');
      if (fallback.error) throw new Error(fallback.error.message);
      return;
    }
    const store = readLocalDb();
    store.partners = (store.partners || []).filter((p) => p.id !== id);
    writeLocalDb(store);
  },

  // ---------------- EMPLOYEES & TALENT BENCH ----------------
  async listEmployees(): Promise<EmployeeRecord[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('employees')
        .select('*')
        .order('updated_at', { ascending: false });
      if (!primary.error) {
        const { data: extRows } = await sb
          .from('csv_imports')
          .select('summary')
          .eq('filename', '__aces_employee_profile_ext__');
        const extByEmp = new Map<string, Partial<EmployeeRecord>>();
        for (const r of extRows || []) {
          const s = (r as { summary?: Partial<EmployeeRecord> & { employee_id?: string } }).summary;
          if (s?.employee_id) extByEmp.set(s.employee_id, s);
        }
        return ((primary.data || []) as Array<Partial<EmployeeRecord> & { id: string }>).map(
          (row) => {
            const ext = extByEmp.get(row.id);
            return hydrateEmployeeRecord(ext ? { ...row, ...ext, id: row.id } : row);
          }
        );
      }

      // Graceful fallback when migration 010 has not been applied yet: read from csv_imports JSONB rows
      const fallback = await sb
        .from('csv_imports')
        .select('*')
        .eq('filename', '__aces_employee_record__')
        .order('created_at', { ascending: false });
      if (fallback.error) throw new Error(fallback.error.message);
      return (fallback.data || [])
        .map((row) => {
          const rec = (row as { id: string; created_at: string; summary?: Record<string, unknown> })
            .summary as Partial<EmployeeRecord> | undefined;
          if (!rec || !rec.full_name) return null;
          return hydrateEmployeeRecord({
            ...rec,
            id: (row as { id: string }).id,
            created_at: rec.created_at || (row as { created_at: string }).created_at,
            updated_at: rec.updated_at || (row as { created_at: string }).created_at,
          });
        })
        .filter((x): x is EmployeeRecord => Boolean(x))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }
    return (readLocalDb().employees || [])
      .map((e) => hydrateEmployeeRecord(e))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async findEmployeeById(id: string): Promise<EmployeeRecord | null> {
    const cleanId = (id || '').trim();
    if (!cleanId) return null;
    const all = await this.listEmployees();
    return all.find((e) => e.id === cleanId) || null;
  },

  async findEmployeeByEmail(email: string): Promise<EmployeeRecord | null> {
    const clean = normalizeEmail(email);
    if (!clean) return null;
    const all = await this.listEmployees();
    return all.find((e) => normalizeEmail(e.email) === clean) || null;
  },

  async findEmployeeForTeamMember(user: TeamMember): Promise<EmployeeRecord | null> {
    const all = await this.listEmployees();
    const cleanEmail = normalizeEmail(user.email);
    return (
      all.find((e) => e.team_member_id && e.team_member_id === user.id) ||
      all.find((e) => cleanEmail && normalizeEmail(e.email) === cleanEmail) ||
      null
    );
  },

  async createEmployee(
    input: Omit<EmployeeRecord, 'id' | 'created_at' | 'updated_at'> & { profile_updated_at?: string }
  ): Promise<EmployeeRecord> {
    const now = new Date().toISOString();
    const cleanEmail = normalizeEmail(input.email);
    const fullName = input.full_name.trim();
    const normalized = {
      ...input,
      full_name: fullName,
      preferred_resume_name: (input.preferred_resume_name || fullName).trim(),
      team_member_id: input.team_member_id ?? null,
      email: cleanEmail,
      domain: (input.domain || '').trim(),
      role_title: (input.role_title || '').trim(),
      skills: Array.isArray(input.skills)
        ? input.skills.map((s) => String(s).trim()).filter(Boolean)
        : [],
      credentials: (input.credentials || '').trim(),
      experience_years:
        typeof input.experience_years === 'number' && Number.isFinite(input.experience_years)
          ? input.experience_years
          : null,
      location: (input.location || '').trim(),
      availability: input.availability || 'available',
      hourly_rate: (input.hourly_rate || '').trim(),
      phone: (input.phone || '').trim(),
      linkedin_url: (input.linkedin_url || '').trim(),
      portfolio_url: (input.portfolio_url || '').trim(),
      contact_visibility: hydrateContactVisibility(input.contact_visibility),
      work_experiences: Array.isArray(input.work_experiences) ? input.work_experiences : [],
      education: Array.isArray(input.education) ? input.education : [],
      languages: Array.isArray(input.languages) ? input.languages : [],
      tools: Array.isArray(input.tools)
        ? input.tools.map((t) => String(t).trim()).filter(Boolean)
        : [],
      certifications: Array.isArray(input.certifications) ? input.certifications : [],
      resume_text: input.resume_text || '',
      resume_filename: (input.resume_filename || '').trim(),
      resume_url: (input.resume_url || '').trim(),
      tailored_resumes: Array.isArray(input.tailored_resumes) ? input.tailored_resumes : [],
      notes: input.notes || '',
      profile_updated_at: input.profile_updated_at || now,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const sbSafeCreatedBy = toUuidOrNull(normalized.created_by);
      const sbSafeTeamMemberId = toUuidOrNull(normalized.team_member_id);
      const sbPayload = {
        ...normalized,
        team_member_id: sbSafeTeamMemberId,
        created_by: sbSafeCreatedBy,
      };
      const primary = await sb.from('employees').insert(sbPayload).select('*').single();
      if (!primary.error) {
        return hydrateEmployeeRecord(primary.data as Partial<EmployeeRecord> & { id: string });
      }

      // If migration 010 exists without migration 012 columns, insert base columns + save extension sidecar
      if (/column|schema cache/i.test(primary.error.message)) {
        const basePayload = {
          full_name: normalized.full_name,
          email: normalized.email,
          domain: normalized.domain,
          role_title: normalized.role_title,
          skills: normalized.skills,
          credentials: normalized.credentials,
          experience_years: normalized.experience_years,
          location: normalized.location,
          availability: normalized.availability,
          hourly_rate: normalized.hourly_rate,
          phone: normalized.phone,
          linkedin_url: normalized.linkedin_url,
          portfolio_url: normalized.portfolio_url,
          resume_text: normalized.resume_text,
          resume_filename: normalized.resume_filename,
          resume_url: normalized.resume_url,
          tailored_resumes: normalized.tailored_resumes,
          notes: normalized.notes,
          created_by: sbSafeCreatedBy,
        };
        const retry = await sb.from('employees').insert(basePayload).select('*').single();
        if (!retry.error && retry.data) {
          const empId = (retry.data as { id: string }).id;
          const extPayload = {
            employee_id: empId,
            preferred_resume_name: normalized.preferred_resume_name,
            team_member_id: sbSafeTeamMemberId,
            contact_visibility: normalized.contact_visibility,
            work_experiences: normalized.work_experiences,
            education: normalized.education,
            languages: normalized.languages,
            tools: normalized.tools,
            certifications: normalized.certifications,
            profile_updated_at: normalized.profile_updated_at,
          };
          await sb.from('csv_imports').insert({
            filename: '__aces_employee_profile_ext__',
            imported_by: sbSafeCreatedBy,
            total_rows: 1,
            created_count: 1,
            duplicate_count: 0,
            error_count: 0,
            summary: extPayload,
          });
          return hydrateEmployeeRecord({ ...(retry.data as Record<string, unknown>), ...extPayload, id: empId });
        }
      }

      const summaryPayload = {
        ...sbPayload,
        created_at: now,
        updated_at: now,
      };
      const fallback = await sb
        .from('csv_imports')
        .insert({
          filename: '__aces_employee_record__',
          imported_by: sbSafeCreatedBy,
          total_rows: normalized.tailored_resumes.length,
          created_count: 1,
          duplicate_count: 0,
          error_count: 0,
          summary: summaryPayload,
        })
        .select('*')
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return hydrateEmployeeRecord({
        ...normalized,
        id: (fallback.data as { id: string }).id,
        created_at: now,
        updated_at: now,
      });
    }

    const store = readLocalDb();
    const created: EmployeeRecord = hydrateEmployeeRecord({
      ...normalized,
      id: genId(),
      created_at: now,
      updated_at: now,
    });
    store.employees = [created, ...(store.employees || [])];
    writeLocalDb(store);
    return created;
  },

  async updateEmployee(id: string, patch: Partial<EmployeeRecord>): Promise<EmployeeRecord> {
    const now = new Date().toISOString();
    const cleanPatch: Partial<EmployeeRecord> & { updated_at: string } = {
      ...patch,
      updated_at: now,
    };
    if (cleanPatch.email !== undefined) cleanPatch.email = normalizeEmail(cleanPatch.email);
    if (cleanPatch.full_name !== undefined) cleanPatch.full_name = cleanPatch.full_name.trim();
    if (cleanPatch.preferred_resume_name !== undefined) {
      cleanPatch.preferred_resume_name = cleanPatch.preferred_resume_name.trim();
    }
    if (cleanPatch.domain !== undefined) cleanPatch.domain = cleanPatch.domain.trim();
    if (cleanPatch.skills !== undefined) {
      cleanPatch.skills = Array.isArray(cleanPatch.skills)
        ? cleanPatch.skills.map((s) => String(s).trim()).filter(Boolean)
        : [];
    }
    if (cleanPatch.tools !== undefined) {
      cleanPatch.tools = Array.isArray(cleanPatch.tools)
        ? cleanPatch.tools.map((t) => String(t).trim()).filter(Boolean)
        : [];
    }

    const profileTouchKeys: Array<keyof EmployeeRecord> = [
      'full_name',
      'preferred_resume_name',
      'email',
      'domain',
      'role_title',
      'skills',
      'credentials',
      'experience_years',
      'location',
      'phone',
      'linkedin_url',
      'portfolio_url',
      'contact_visibility',
      'work_experiences',
      'education',
      'languages',
      'tools',
      'certifications',
      'resume_text',
    ];
    if (
      cleanPatch.profile_updated_at === undefined &&
      profileTouchKeys.some((k) => patch[k] !== undefined)
    ) {
      cleanPatch.profile_updated_at = now;
    }

    delete cleanPatch.id;
    delete cleanPatch.created_at;

    const sb = getSupabaseAdmin();
    if (sb) {
      if (cleanPatch.team_member_id !== undefined) {
        cleanPatch.team_member_id = toUuidOrNull(cleanPatch.team_member_id);
      }
      const primary = await sb
        .from('employees')
        .update(cleanPatch)
        .eq('id', id)
        .select('*')
        .single();
      if (!primary.error) {
        return hydrateEmployeeRecord(primary.data as Partial<EmployeeRecord> & { id: string });
      }

      // If migration 010 exists without migration 012 columns, update base columns + upsert extension sidecar
      if (/column|schema cache/i.test(primary.error.message)) {
        const extKeys = new Set([
          'preferred_resume_name',
          'team_member_id',
          'contact_visibility',
          'work_experiences',
          'education',
          'languages',
          'tools',
          'certifications',
          'profile_updated_at',
        ]);
        const basePatch: Record<string, unknown> = {};
        const extPatch: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(cleanPatch)) {
          if (extKeys.has(k)) extPatch[k] = v;
          else basePatch[k] = v;
        }
        const retry = await sb
          .from('employees')
          .update(basePatch)
          .eq('id', id)
          .select('*')
          .single();
        if (!retry.error && retry.data) {
          const { data: extRows } = await sb
            .from('csv_imports')
            .select('id, summary')
            .eq('filename', '__aces_employee_profile_ext__');
          const matchRow = (extRows || []).find(
            (r) =>
              ((r as { summary?: { employee_id?: string } }).summary?.employee_id || '') === id
          ) as { id: string; summary?: Record<string, unknown> } | undefined;
          const mergedExt = {
            ...(matchRow?.summary || {}),
            ...extPatch,
            employee_id: id,
          };
          if (matchRow?.id) {
            await sb.from('csv_imports').update({ summary: mergedExt }).eq('id', matchRow.id);
          } else {
            await sb.from('csv_imports').insert({
              filename: '__aces_employee_profile_ext__',
              imported_by: null,
              total_rows: 1,
              created_count: 1,
              duplicate_count: 0,
              error_count: 0,
              summary: mergedExt,
            });
          }
          return hydrateEmployeeRecord({ ...(retry.data as Record<string, unknown>), ...mergedExt, id });
        }
      }

      const { data: existing, error: fetchErr } = await sb
        .from('csv_imports')
        .select('*')
        .eq('id', id)
        .eq('filename', '__aces_employee_record__')
        .single();
      if (fetchErr || !existing) throw new Error(fetchErr?.message || 'Employee not found');
      const prev = ((existing as { summary?: Record<string, unknown> }).summary ||
        {}) as Partial<EmployeeRecord>;
      const merged = hydrateEmployeeRecord({
        ...prev,
        ...cleanPatch,
        id,
        created_at: prev.created_at || (existing as { created_at: string }).created_at,
        updated_at: now,
      });
      const { error: updErr } = await sb
        .from('csv_imports')
        .update({
          total_rows: merged.tailored_resumes.length,
          summary: merged,
        })
        .eq('id', id);
      if (updErr) throw new Error(updErr.message);
      return merged;
    }

    const store = readLocalDb();
    const list = store.employees || [];
    const idx = list.findIndex((e) => e.id === id);
    if (idx < 0) throw new Error('Employee not found');
    const updated = hydrateEmployeeRecord({
      ...list[idx],
      ...cleanPatch,
      id,
      updated_at: now,
    });
    list[idx] = updated;
    store.employees = list;
    writeLocalDb(store);
    return updated;
  },

  async deleteEmployee(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb.from('employees').delete().eq('id', id);
      if (!primary.error) {
        const { data: extRows } = await sb
          .from('csv_imports')
          .select('id, summary')
          .eq('filename', '__aces_employee_profile_ext__');
        for (const r of extRows || []) {
          const row = r as { id: string; summary?: { employee_id?: string } };
          if (row.summary?.employee_id === id) {
            await sb.from('csv_imports').delete().eq('id', row.id);
          }
        }
        return;
      }
      const fallback = await sb
        .from('csv_imports')
        .delete()
        .eq('id', id)
        .eq('filename', '__aces_employee_record__');
      if (fallback.error) throw new Error(fallback.error.message);
      return;
    }
    const store = readLocalDb();
    store.employees = (store.employees || []).filter((e) => e.id !== id);
    writeLocalDb(store);
  },

  async deleteEmployeesBatch(ids: string[]): Promise<number> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb.from('employees').delete().in('id', uniqueIds).select('id');
      if (!primary.error) {
        return primary.data?.length ?? uniqueIds.length;
      }
      const fallback = await sb
        .from('csv_imports')
        .delete()
        .in('id', uniqueIds)
        .eq('filename', '__aces_employee_record__')
        .select('id');
      if (fallback.error) throw new Error(fallback.error.message);
      return fallback.data?.length ?? uniqueIds.length;
    }
    const idSet = new Set(uniqueIds);
    const store = readLocalDb();
    const list = store.employees || [];
    const before = list.length;
    store.employees = list.filter((e) => !idSet.has(e.id));
    writeLocalDb(store);
    return before - store.employees.length;
  },

  async updateEmployeesBatch(
    ids: string[],
    patch: Partial<Pick<EmployeeRecord, 'availability' | 'domain'>>
  ): Promise<number> {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (uniqueIds.length === 0) return 0;
    const now = new Date().toISOString();
    const cleanPatch: Partial<Pick<EmployeeRecord, 'availability' | 'domain'>> = {};
    if (patch.availability !== undefined) cleanPatch.availability = patch.availability;
    if (patch.domain !== undefined) cleanPatch.domain = patch.domain.trim();
    if (Object.keys(cleanPatch).length === 0) return 0;

    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('employees')
        .update({ ...cleanPatch, updated_at: now })
        .in('id', uniqueIds)
        .select('id');
      if (!primary.error) {
        return primary.data?.length ?? uniqueIds.length;
      }
      let updatedCount = 0;
      for (const id of uniqueIds) {
        try {
          await this.updateEmployee(id, cleanPatch);
          updatedCount++;
        } catch {
          // Ignore missing IDs in partial batch updates
        }
      }
      return updatedCount;
    }

    const idSet = new Set(uniqueIds);
    const store = readLocalDb();
    let updatedCount = 0;
    store.employees = (store.employees || []).map((emp) => {
      if (!idSet.has(emp.id)) return emp;
      updatedCount++;
      return hydrateEmployeeRecord({ ...emp, ...cleanPatch, updated_at: now });
    });
    writeLocalDb(store);
    return updatedCount;
  },

  // ---------------- ACES PROJECTS & BATCH RESUMES ----------------
  async listResumeProjects(): Promise<ResumeProject[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      let primaryRows: ResumeProject[] | null = null;
      const primary = await sb
        .from('resume_projects')
        .select('id, name, project_category, status, data, created_by, created_at, updated_at')
        .order('updated_at', { ascending: false });
      if (!primary.error) {
        primaryRows = (primary.data || []).map((r) => {
          const row = r as {
            id: string;
            name: string;
            project_category?: string;
            status?: string;
            data?: Partial<ResumeProject>;
            created_by?: string | null;
            created_at: string;
            updated_at: string;
          };
          const d = row.data || {};
          return {
            ...(d as ResumeProject),
            id: row.id,
            name: d.name || row.name || 'ACES Project',
            project_category: (d.project_category || row.project_category || 'custom') as ResumeProject['project_category'],
            target_role: d.target_role || 'Specialist',
            status: (d.status || row.status || 'active') as ResumeProject['status'],
            description: d.description || '',
            responsibilities: Array.isArray(d.responsibilities) ? d.responsibilities : [],
            required_skills: Array.isArray(d.required_skills) ? d.required_skills : [],
            preferred_skills: Array.isArray(d.preferred_skills) ? d.preferred_skills : [],
            required_languages: Array.isArray(d.required_languages) ? d.required_languages : [],
            required_tools: Array.isArray(d.required_tools) ? d.required_tools : [],
            relevant_qualifications: Array.isArray(d.relevant_qualifications) ? d.relevant_qualifications : [],
            allow_transferable: d.allow_transferable !== false,
            assigned_employee_ids: Array.isArray(d.assigned_employee_ids) ? d.assigned_employee_ids : [],
            requirements_updated_at: d.requirements_updated_at || row.updated_at,
            created_by: d.created_by ?? row.created_by ?? null,
            created_at: d.created_at || row.created_at,
            updated_at: d.updated_at || row.updated_at,
          };
        });
      }

      let rows: ResumeProject[] = primaryRows ?? [];
      if (primaryRows === null) {
        const fallback = await sb
          .from('csv_imports')
          .select('*')
          .eq('filename', '__aces_resume_project__')
          .order('created_at', { ascending: false });
        if (fallback.error) throw new Error(fallback.error.message);
        rows = (fallback.data || [])
          .map((r) => {
            const row = r as { id: string; created_at: string; summary?: Partial<ResumeProject> };
            const d = row.summary;
            if (!d || !d.name) return null;
            return {
              ...(d as ResumeProject),
              id: row.id,
              responsibilities: Array.isArray(d.responsibilities) ? d.responsibilities : [],
              required_skills: Array.isArray(d.required_skills) ? d.required_skills : [],
              preferred_skills: Array.isArray(d.preferred_skills) ? d.preferred_skills : [],
              required_languages: Array.isArray(d.required_languages) ? d.required_languages : [],
              required_tools: Array.isArray(d.required_tools) ? d.required_tools : [],
              relevant_qualifications: Array.isArray(d.relevant_qualifications) ? d.relevant_qualifications : [],
              allow_transferable: d.allow_transferable !== false,
              assigned_employee_ids: Array.isArray(d.assigned_employee_ids) ? d.assigned_employee_ids : [],
              requirements_updated_at: d.requirements_updated_at || d.updated_at || row.created_at,
              created_at: d.created_at || row.created_at,
              updated_at: d.updated_at || row.created_at,
            };
          })
          .filter((x): x is ResumeProject => Boolean(x))
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      }

      if (rows.length === 0) {
        const { data: seedMark } = await sb
          .from('csv_imports')
          .select('id')
          .eq('filename', '__aces_projects_seeded__')
          .limit(1)
          .maybeSingle();
        if (!seedMark) {
          if (!seedingProjectsPromise) {
            seedingProjectsPromise = (async () => {
              const { data: recheck } = await sb
                .from('csv_imports')
                .select('id')
                .eq('filename', '__aces_projects_seeded__')
                .limit(1)
                .maybeSingle();
              if (recheck) return [];

              const defaults = createDefaultResumeProjects();
              const created: ResumeProject[] = [];
              for (const d of defaults) {
                created.push(
                  await this.createResumeProject({
                    ...d,
                    created_by: null,
                    assigned_employee_ids: [],
                  })
                );
              }
              await sb.from('csv_imports').insert({
                filename: '__aces_projects_seeded__',
                imported_by: null,
                total_rows: created.length,
                created_count: created.length,
                duplicate_count: 0,
                error_count: 0,
                summary: { seeded_at: new Date().toISOString() },
              });
              return created;
            })().finally(() => {
              seedingProjectsPromise = null;
            });
          }
          try {
            const seeded = await seedingProjectsPromise;
            if (seeded.length > 0) return seeded;
          } catch (seedErr) {
            console.error('Resume project auto-seeding warning:', seedErr);
          }
        }
      }
      return rows;
    }

    const store = readLocalDb();
    if (!store.resume_projects) {
      const defaults = createDefaultResumeProjects();
      store.resume_projects = defaults;
      writeLocalDb(store);
      return defaults;
    }
    return [...store.resume_projects].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },

  async findResumeProjectById(id: string): Promise<ResumeProject | null> {
    const cleanId = (id || '').trim();
    if (!cleanId) return null;
    const all = await this.listResumeProjects();
    return all.find((p) => p.id === cleanId) || null;
  },

  async createResumeProject(
    input: Omit<ResumeProject, 'id' | 'created_at' | 'updated_at' | 'requirements_updated_at'>
  ): Promise<ResumeProject> {
    const now = new Date().toISOString();
    const normalized: Omit<ResumeProject, 'id'> = {
      name: input.name.trim(),
      project_category: input.project_category || 'custom',
      target_role: (input.target_role || 'Specialist').trim(),
      client_company_id: input.client_company_id ?? null,
      partner_id: input.partner_id ?? null,
      client_name: (input.client_name || '').trim(),
      status: input.status || 'active',
      description: input.description || '',
      responsibilities: Array.isArray(input.responsibilities) ? input.responsibilities.filter(Boolean) : [],
      required_skills: Array.isArray(input.required_skills) ? input.required_skills.filter(Boolean) : [],
      preferred_skills: Array.isArray(input.preferred_skills) ? input.preferred_skills.filter(Boolean) : [],
      required_languages: Array.isArray(input.required_languages) ? input.required_languages : [],
      required_tools: Array.isArray(input.required_tools) ? input.required_tools.filter(Boolean) : [],
      relevant_qualifications: Array.isArray(input.relevant_qualifications)
        ? input.relevant_qualifications.filter(Boolean)
        : [],
      allow_transferable: input.allow_transferable !== false,
      assigned_employee_ids: Array.isArray(input.assigned_employee_ids) ? input.assigned_employee_ids : [],
      requirements_updated_at: now,
      created_by: input.created_by ?? null,
      created_at: now,
      updated_at: now,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const sbSafeCreatedBy = toUuidOrNull(normalized.created_by);
      const sbNormalized = { ...normalized, created_by: sbSafeCreatedBy };
      const primary = await sb
        .from('resume_projects')
        .insert({
          name: sbNormalized.name,
          project_category: sbNormalized.project_category,
          status: sbNormalized.status,
          data: sbNormalized,
          created_by: sbSafeCreatedBy,
          created_at: now,
          updated_at: now,
        })
        .select('id')
        .single();
      if (!primary.error && primary.data) {
        return { ...sbNormalized, id: (primary.data as { id: string }).id };
      }
      const fallback = await sb
        .from('csv_imports')
        .insert({
          filename: '__aces_resume_project__',
          imported_by: sbSafeCreatedBy,
          total_rows: sbNormalized.assigned_employee_ids.length,
          created_count: 1,
          duplicate_count: 0,
          error_count: 0,
          summary: sbNormalized,
        })
        .select('id')
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return { ...sbNormalized, id: (fallback.data as { id: string }).id };
    }

    const store = readLocalDb();
    const created: ResumeProject = { ...normalized, id: genId() };
    store.resume_projects = [created, ...(store.resume_projects || [])];
    writeLocalDb(store);
    return created;
  },

  async updateResumeProject(id: string, patch: Partial<ResumeProject>): Promise<ResumeProject> {
    const existing = await this.findResumeProjectById(id);
    if (!existing) throw new Error('Project not found');
    const now = new Date().toISOString();

    const reqKeys: Array<keyof ResumeProject> = [
      'name',
      'project_category',
      'target_role',
      'description',
      'responsibilities',
      'required_skills',
      'preferred_skills',
      'required_languages',
      'required_tools',
      'relevant_qualifications',
      'allow_transferable',
    ];
    const reqChanged = reqKeys.some((k) => patch[k] !== undefined);

    const next: ResumeProject = {
      ...existing,
      ...patch,
      id: existing.id,
      name: (patch.name ?? existing.name).trim(),
      target_role: (patch.target_role ?? existing.target_role).trim(),
      created_at: existing.created_at,
      requirements_updated_at: reqChanged ? now : existing.requirements_updated_at,
      updated_at: now,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('resume_projects')
        .update({
          name: next.name,
          project_category: next.project_category,
          status: next.status,
          data: next,
          updated_at: now,
        })
        .eq('id', id)
        .select('id')
        .single();
      if (!primary.error) return next;

      const { error: fbErr } = await sb
        .from('csv_imports')
        .update({
          total_rows: next.assigned_employee_ids.length,
          summary: next,
        })
        .eq('id', id)
        .eq('filename', '__aces_resume_project__');
      if (fbErr) throw new Error(fbErr.message);
      return next;
    }

    const store = readLocalDb();
    const list = store.resume_projects || [];
    const idx = list.findIndex((p) => p.id === id);
    if (idx < 0) throw new Error('Project not found');
    list[idx] = next;
    store.resume_projects = list;
    writeLocalDb(store);
    return next;
  },

  async deleteResumeProject(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb.from('resume_projects').delete().eq('id', id);
      if (!primary.error) return;
      const fb = await sb
        .from('csv_imports')
        .delete()
        .eq('id', id)
        .eq('filename', '__aces_resume_project__');
      if (fb.error) throw new Error(fb.error.message);
      return;
    }
    const store = readLocalDb();
    store.resume_projects = (store.resume_projects || []).filter((p) => p.id !== id);
    writeLocalDb(store);
  },

  async listProjectResumes(filter?: {
    projectId?: string;
    employeeId?: string;
    batchId?: string;
  }): Promise<ProjectResumeRecord[]> {
    const sb = getSupabaseAdmin();
    let rows: ProjectResumeRecord[] = [];
    if (sb) {
      const primary = await sb
        .from('project_resumes')
        .select('id, project_id, employee_id, version, status, data, generated_by, generated_at')
        .order('generated_at', { ascending: false });
      if (!primary.error) {
        rows = (primary.data || []).map((r) => {
          const row = r as {
            id: string;
            project_id: string;
            employee_id: string;
            version: number;
            status: 'finalized';
            data?: Partial<ProjectResumeRecord>;
            generated_by?: string | null;
            generated_at: string;
          };
          return {
            ...(row.data as ProjectResumeRecord),
            id: row.id,
            project_id: row.project_id,
            employee_id: row.employee_id,
            version: row.version || row.data?.version || 1,
            status: 'finalized',
            generated_by: row.generated_by ?? row.data?.generated_by ?? null,
            generated_at: row.generated_at || row.data?.generated_at || new Date().toISOString(),
          };
        });
      } else {
        const fb = await sb
          .from('csv_imports')
          .select('*')
          .eq('filename', '__aces_project_resume__')
          .order('created_at', { ascending: false });
        if (fb.error) throw new Error(fb.error.message);
        rows = (fb.data || [])
          .map((r) => {
            const row = r as { id: string; created_at: string; summary?: Partial<ProjectResumeRecord> };
            const d = row.summary;
            if (!d || !d.employee_id || !d.project_id) return null;
            return {
              ...(d as ProjectResumeRecord),
              id: row.id,
              generated_at: d.generated_at || row.created_at,
            };
          })
          .filter((x): x is ProjectResumeRecord => Boolean(x));
      }
    } else {
      rows = [...(readLocalDb().project_resumes || [])];
    }

    rows.sort((a, b) => b.generated_at.localeCompare(a.generated_at));
    return rows.filter((r) => {
      if (filter?.projectId && r.project_id !== filter.projectId) return false;
      if (filter?.employeeId && r.employee_id !== filter.employeeId) return false;
      if (filter?.batchId && r.batch_id !== filter.batchId) return false;
      return true;
    });
  },

  async findProjectResumeById(id: string): Promise<ProjectResumeRecord | null> {
    const cleanId = (id || '').trim();
    if (!cleanId) return null;
    const all = await this.listProjectResumes();
    return all.find((r) => r.id === cleanId) || null;
  },

  async getNextProjectResumeVersion(employeeId: string, projectId: string): Promise<number> {
    const existing = await this.listProjectResumes({ employeeId, projectId });
    const maxV = existing.reduce((m, r) => Math.max(m, r.version || 0), 0);
    return maxV + 1;
  },

  async createProjectResume(
    input: Omit<ProjectResumeRecord, 'id' | 'generated_at'> & { generated_at?: string }
  ): Promise<ProjectResumeRecord> {
    const now = input.generated_at || new Date().toISOString();
    const recordWithoutId: Omit<ProjectResumeRecord, 'id'> = {
      ...input,
      status: 'finalized',
      generated_at: now,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const sbSafeGeneratedBy = toUuidOrNull(recordWithoutId.generated_by);
      const sbRecord = { ...recordWithoutId, generated_by: sbSafeGeneratedBy };
      const primary = await sb
        .from('project_resumes')
        .insert({
          project_id: sbRecord.project_id,
          employee_id: sbRecord.employee_id,
          version: sbRecord.version,
          status: 'finalized',
          data: sbRecord,
          generated_by: sbSafeGeneratedBy,
          generated_at: now,
        })
        .select('id')
        .single();
      if (!primary.error && primary.data) {
        return { ...sbRecord, id: (primary.data as { id: string }).id };
      }

      const fb = await sb
        .from('csv_imports')
        .insert({
          filename: '__aces_project_resume__',
          imported_by: sbSafeGeneratedBy,
          total_rows: 1,
          created_count: sbRecord.version,
          duplicate_count: 0,
          error_count: 0,
          summary: sbRecord,
        })
        .select('id')
        .single();
      if (fb.error) throw new Error(fb.error.message);
      return { ...sbRecord, id: (fb.data as { id: string }).id };
    }

    const store = readLocalDb();
    const created: ProjectResumeRecord = { ...recordWithoutId, id: genId() };
    store.project_resumes = [created, ...(store.project_resumes || [])];
    writeLocalDb(store);
    return created;
  },

  async listResumeBatchRuns(projectId?: string): Promise<ResumeBatchRun[]> {
    const sb = getSupabaseAdmin();
    let rows: ResumeBatchRun[] = [];
    if (sb) {
      const primary = await sb
        .from('resume_batch_runs')
        .select('id, project_id, data, created_at, updated_at')
        .order('created_at', { ascending: false });
      if (!primary.error) {
        rows = (primary.data || []).map((r) => {
          const row = r as {
            id: string;
            project_id: string;
            data?: Partial<ResumeBatchRun>;
            created_at: string;
            updated_at: string;
          };
          return {
            ...(row.data as ResumeBatchRun),
            id: row.id,
            project_id: row.project_id,
            created_at: row.created_at || row.data?.created_at || new Date().toISOString(),
            updated_at: row.updated_at || row.data?.updated_at || new Date().toISOString(),
          };
        });
      } else {
        const fb = await sb
          .from('csv_imports')
          .select('*')
          .eq('filename', '__aces_resume_batch_run__')
          .order('created_at', { ascending: false });
        if (fb.error) throw new Error(fb.error.message);
        rows = (fb.data || [])
          .map((r) => {
            const row = r as { id: string; created_at: string; summary?: Partial<ResumeBatchRun> };
            const d = row.summary;
            if (!d || !d.project_id) return null;
            return {
              ...(d as ResumeBatchRun),
              id: row.id,
              created_at: d.created_at || row.created_at,
              updated_at: d.updated_at || row.created_at,
            };
          })
          .filter((x): x is ResumeBatchRun => Boolean(x));
      }
    } else {
      rows = [...(readLocalDb().resume_batch_runs || [])];
    }
    rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return projectId ? rows.filter((r) => r.project_id === projectId) : rows;
  },

  async createResumeBatchRun(
    input: Omit<ResumeBatchRun, 'id' | 'created_at' | 'updated_at'>
  ): Promise<ResumeBatchRun> {
    const now = new Date().toISOString();
    const payload: Omit<ResumeBatchRun, 'id'> = {
      ...input,
      created_at: now,
      updated_at: now,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const sbSafeCreatedBy = toUuidOrNull(payload.created_by);
      const sbPayload = { ...payload, created_by: sbSafeCreatedBy };
      const primary = await sb
        .from('resume_batch_runs')
        .insert({
          project_id: sbPayload.project_id,
          data: sbPayload,
          created_by: sbSafeCreatedBy,
          created_at: now,
          updated_at: now,
        })
        .select('id')
        .single();
      if (!primary.error && primary.data) {
        return { ...sbPayload, id: (primary.data as { id: string }).id };
      }
      const fb = await sb
        .from('csv_imports')
        .insert({
          filename: '__aces_resume_batch_run__',
          imported_by: sbSafeCreatedBy,
          total_rows: sbPayload.total_count,
          created_count: sbPayload.succeeded_count,
          duplicate_count: 0,
          error_count: sbPayload.failed_count,
          summary: sbPayload,
        })
        .select('id')
        .single();
      if (fb.error) throw new Error(fb.error.message);
      return { ...sbPayload, id: (fb.data as { id: string }).id };
    }

    const store = readLocalDb();
    const created: ResumeBatchRun = { ...payload, id: genId() };
    store.resume_batch_runs = [created, ...(store.resume_batch_runs || [])];
    writeLocalDb(store);
    return created;
  },

  async updateResumeBatchRun(id: string, patch: Partial<ResumeBatchRun>): Promise<ResumeBatchRun> {
    const all = await this.listResumeBatchRuns();
    const existing = all.find((b) => b.id === id);
    if (!existing) throw new Error('Batch run not found');
    const now = new Date().toISOString();
    const next: ResumeBatchRun = {
      ...existing,
      ...patch,
      id: existing.id,
      updated_at: now,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('resume_batch_runs')
        .update({ data: next, updated_at: now })
        .eq('id', id)
        .select('id')
        .single();
      if (!primary.error) return next;

      const { error: fbErr } = await sb
        .from('csv_imports')
        .update({
          total_rows: next.total_count,
          created_count: next.succeeded_count,
          error_count: next.failed_count,
          summary: next,
        })
        .eq('id', id)
        .eq('filename', '__aces_resume_batch_run__');
      if (fbErr) throw new Error(fbErr.message);
      return next;
    }

    const store = readLocalDb();
    const list = store.resume_batch_runs || [];
    const idx = list.findIndex((b) => b.id === id);
    if (idx < 0) throw new Error('Batch run not found');
    list[idx] = next;
    store.resume_batch_runs = list;
    writeLocalDb(store);
    return next;
  },

  // ---------------- TEAM / ACES PROJECT CV PACKETS ----------------
  async listTeamCvs(): Promise<TeamCvRecord[]> {
    const sb = getSupabaseAdmin();
    let rows: TeamCvRecord[] = [];
    if (sb) {
      const fb = await sb
        .from('csv_imports')
        .select('*')
        .eq('filename', '__aces_team_cv__')
        .order('created_at', { ascending: false });
      if (fb.error) throw new Error(fb.error.message);
      rows = (fb.data || [])
        .map((r) => {
          const row = r as { id: string; created_at: string; summary?: Partial<TeamCvRecord> };
          const d = row.summary;
          if (!d || !d.title) return null;
          return {
            ...(d as TeamCvRecord),
            id: row.id,
            created_at: d.created_at || row.created_at || new Date().toISOString(),
            updated_at: d.updated_at || d.created_at || row.created_at || new Date().toISOString(),
          };
        })
        .filter((x): x is TeamCvRecord => Boolean(x));
    } else {
      rows = [...(readLocalDb().team_cvs || [])];
    }
    rows.sort((a, b) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at));
    return rows;
  },

  async findTeamCvById(id: string): Promise<TeamCvRecord | null> {
    const all = await this.listTeamCvs();
    return all.find((t) => t.id === id) || null;
  },

  async createTeamCv(
    input: Omit<TeamCvRecord, 'id' | 'created_at' | 'updated_at'>
  ): Promise<TeamCvRecord> {
    const now = new Date().toISOString();
    const recordWithoutId: Omit<TeamCvRecord, 'id'> = {
      ...input,
      created_at: now,
      updated_at: now,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const sbSafeGenBy = toUuidOrNull(recordWithoutId.generated_by);
      const sbPayload = { ...recordWithoutId, generated_by: sbSafeGenBy };
      const fb = await sb
        .from('csv_imports')
        .insert({
          filename: '__aces_team_cv__',
          imported_by: sbSafeGenBy,
          total_rows: sbPayload.members?.length || 0,
          created_count: sbPayload.version || 1,
          duplicate_count: 0,
          error_count: 0,
          summary: sbPayload,
        })
        .select('id')
        .single();
      if (fb.error) throw new Error(fb.error.message);
      return { ...sbPayload, id: (fb.data as { id: string }).id };
    }

    const store = readLocalDb();
    const created: TeamCvRecord = { ...recordWithoutId, id: genId() };
    store.team_cvs = [created, ...(store.team_cvs || [])];
    writeLocalDb(store);
    return created;
  },

  async updateTeamCv(id: string, patch: Partial<TeamCvRecord>): Promise<TeamCvRecord> {
    const existing = await this.findTeamCvById(id);
    if (!existing) throw new Error('Team CV packet not found.');
    const now = new Date().toISOString();
    const next: TeamCvRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      created_at: existing.created_at,
      updated_at: now,
    };

    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb
        .from('csv_imports')
        .update({
          total_rows: next.members?.length || 0,
          created_count: next.version || 1,
          summary: next,
        })
        .eq('id', id)
        .eq('filename', '__aces_team_cv__');
      if (error) throw new Error(error.message);
      return next;
    }

    const store = readLocalDb();
    const list = store.team_cvs || [];
    const idx = list.findIndex((t) => t.id === id);
    if (idx < 0) throw new Error('Team CV packet not found.');
    list[idx] = next;
    store.team_cvs = list;
    writeLocalDb(store);
    return next;
  },

  async deleteTeamCv(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { error } = await sb
        .from('csv_imports')
        .delete()
        .eq('id', id)
        .eq('filename', '__aces_team_cv__');
      if (error) throw new Error(error.message);
      return;
    }
    const store = readLocalDb();
    store.team_cvs = (store.team_cvs || []).filter((t) => t.id !== id);
    writeLocalDb(store);
  },

  // ---------------- ACES OWN COMPANY PROFILE & KNOWLEDGE BASE ----------------
  async getAcesProfile(): Promise<AcesCompanyProfile> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('aces_company_profile')
        .select('data, updated_by, updated_at')
        .eq('id', 1)
        .maybeSingle();
      if (!primary.error) {
        if (!primary.data) return createDefaultAcesCompanyProfile();
        const row = primary.data as {
          data?: Partial<AcesCompanyProfile>;
          updated_by?: string | null;
          updated_at?: string;
        };
        return hydrateAcesCompanyProfile({
          ...(row.data || {}),
          updated_by: row.data?.updated_by ?? row.updated_by ?? null,
          updated_at: row.data?.updated_at || row.updated_at,
        });
      }

      // Graceful fallback when migration 011 has not been applied yet
      const fallback = await sb
        .from('csv_imports')
        .select('id, created_at, summary')
        .eq('filename', '__aces_company_profile__')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (fallback.error) throw new Error(fallback.error.message);
      if (!fallback.data) return createDefaultAcesCompanyProfile();
      const rec = (fallback.data as { summary?: Partial<AcesCompanyProfile> }).summary;
      return hydrateAcesCompanyProfile(rec);
    }

    return hydrateAcesCompanyProfile(readLocalDb().aces_company_profile);
  },

  async saveAcesProfile(
    next: AcesCompanyProfile,
    actor?: { id?: string | null; name?: string }
  ): Promise<AcesCompanyProfile> {
    const now = new Date().toISOString();
    const hydrated = hydrateAcesCompanyProfile({
      ...next,
      id: 1,
      updated_by: actor?.id ?? next.updated_by ?? null,
      updated_by_name: actor?.name || next.updated_by_name || 'ACES Team',
      updated_at: now,
    });

    const sb = getSupabaseAdmin();
    if (sb) {
      const sbSafeActorId = toUuidOrNull(actor?.id);
      const primary = await sb
        .from('aces_company_profile')
        .upsert(
          {
            id: 1,
            data: hydrated,
            updated_by: sbSafeActorId,
            updated_at: now,
          },
          { onConflict: 'id' }
        )
        .select('id')
        .single();
      if (!primary.error) {
        return hydrated;
      }

      const { data: existingRow } = await sb
        .from('csv_imports')
        .select('id')
        .eq('filename', '__aces_company_profile__')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingRow && (existingRow as { id?: string }).id) {
        const { error: updErr } = await sb
          .from('csv_imports')
          .update({
            imported_by: sbSafeActorId,
            total_rows: hydrated.knowledge_entries.length,
            created_count: hydrated.saved_documents.length,
            summary: hydrated,
          })
          .eq('id', (existingRow as { id: string }).id);
        if (updErr) throw new Error(updErr.message);
      } else {
        const { error: insErr } = await sb.from('csv_imports').insert({
          filename: '__aces_company_profile__',
          imported_by: sbSafeActorId,
          total_rows: hydrated.knowledge_entries.length,
          created_count: hydrated.saved_documents.length,
          duplicate_count: 0,
          error_count: 0,
          summary: hydrated,
        });
        if (insErr) throw new Error(insErr.message);
      }
      return hydrated;
    }

    const store = readLocalDb();
    store.aces_company_profile = hydrated;
    writeLocalDb(store);
    return hydrated;
  },

  async updateAcesProfile(
    patch: Partial<
      Pick<
        AcesCompanyProfile,
        | 'company_name'
        | 'legal_entity_name'
        | 'tagline'
        | 'website'
        | 'contact_email'
        | 'hq_location'
        | 'founded_year'
        | 'founder_leadership'
        | 'company_overview'
        | 'core_pillars'
        | 'flagship_offers_sla'
        | 'pricing_and_commercials'
        | 'security_and_compliance'
        | 'case_studies_and_proof'
        | 'legal_and_billing_details'
      >
    > & {
      add_knowledge_entry?: Omit<
        AcesKnowledgeEntry,
        'id' | 'created_at' | 'updated_at'
      > & { id?: string };
      add_knowledge_entries?: Array<
        Omit<AcesKnowledgeEntry, 'id' | 'created_at' | 'updated_at'> & { id?: string }
      >;
      update_knowledge_entry?: Partial<AcesKnowledgeEntry> & { id: string };
      delete_knowledge_entry_id?: string;
      save_document?: Omit<SavedAcesDocument, 'id' | 'created_at' | 'updated_at'> & {
        id?: string;
      };
      delete_document_id?: string;
    },
    actor?: { id?: string | null; name?: string }
  ): Promise<AcesCompanyProfile> {
    const existing = await this.getAcesProfile();
    const now = new Date().toISOString();
    const actorName = actor?.name || 'ACES Team';

    const next: AcesCompanyProfile = {
      ...existing,
      ...(patch.company_name !== undefined ? { company_name: patch.company_name } : {}),
      ...(patch.legal_entity_name !== undefined
        ? { legal_entity_name: patch.legal_entity_name }
        : {}),
      ...(patch.tagline !== undefined ? { tagline: patch.tagline } : {}),
      ...(patch.website !== undefined ? { website: patch.website } : {}),
      ...(patch.contact_email !== undefined ? { contact_email: patch.contact_email } : {}),
      ...(patch.hq_location !== undefined ? { hq_location: patch.hq_location } : {}),
      ...(patch.founded_year !== undefined ? { founded_year: patch.founded_year } : {}),
      ...(patch.founder_leadership !== undefined
        ? { founder_leadership: patch.founder_leadership }
        : {}),
      ...(patch.company_overview !== undefined
        ? { company_overview: patch.company_overview }
        : {}),
      ...(patch.core_pillars !== undefined ? { core_pillars: patch.core_pillars } : {}),
      ...(patch.flagship_offers_sla !== undefined
        ? { flagship_offers_sla: patch.flagship_offers_sla }
        : {}),
      ...(patch.pricing_and_commercials !== undefined
        ? { pricing_and_commercials: patch.pricing_and_commercials }
        : {}),
      ...(patch.security_and_compliance !== undefined
        ? { security_and_compliance: patch.security_and_compliance }
        : {}),
      ...(patch.case_studies_and_proof !== undefined
        ? { case_studies_and_proof: patch.case_studies_and_proof }
        : {}),
      ...(patch.legal_and_billing_details !== undefined
        ? { legal_and_billing_details: patch.legal_and_billing_details }
        : {}),
    };

    let knowledge = [...existing.knowledge_entries];
    const incomingEntries = [
      ...(patch.add_knowledge_entry ? [patch.add_knowledge_entry] : []),
      ...(Array.isArray(patch.add_knowledge_entries) ? patch.add_knowledge_entries : []),
    ];
    if (incomingEntries.length > 0) {
      const built = incomingEntries
        .filter((e) => e && (e.title?.trim() || e.content?.trim()))
        .map(
          (e): AcesKnowledgeEntry => ({
            id: e.id || genId(),
            title: (e.title || 'Untitled Info').trim(),
            category: e.category || 'general',
            content: (e.content || '').trim(),
            tags: Array.isArray(e.tags)
              ? e.tags.map((t) => String(t).trim()).filter(Boolean)
              : [],
            source: e.source || 'manual',
            filename: e.filename?.trim() || undefined,
            updated_by: e.updated_by || actorName,
            created_at: now,
            updated_at: now,
          })
        );
      knowledge = [...built, ...knowledge];
    }

    if (patch.update_knowledge_entry?.id) {
      const upd = patch.update_knowledge_entry;
      knowledge = knowledge.map((k) =>
        k.id === upd.id
          ? {
              ...k,
              ...(upd.title !== undefined ? { title: upd.title.trim() } : {}),
              ...(upd.category !== undefined ? { category: upd.category } : {}),
              ...(upd.content !== undefined ? { content: upd.content.trim() } : {}),
              ...(upd.tags !== undefined
                ? { tags: upd.tags.map((t) => String(t).trim()).filter(Boolean) }
                : {}),
              updated_by: actorName,
              updated_at: now,
            }
          : k
      );
    }

    if (patch.delete_knowledge_entry_id) {
      knowledge = knowledge.filter((k) => k.id !== patch.delete_knowledge_entry_id);
    }
    next.knowledge_entries = knowledge;

    let docs = [...existing.saved_documents];
    if (patch.save_document) {
      const docIn = patch.save_document;
      const existingDoc = docIn.id ? docs.find((d) => d.id === docIn.id) : undefined;
      const savedDoc: SavedAcesDocument = {
        id: docIn.id || genId(),
        title: (docIn.title || 'ACES Document').trim(),
        document_type: docIn.document_type || 'custom',
        prompt: docIn.prompt || '',
        company_id: docIn.company_id ?? null,
        company_name: docIn.company_name || '',
        executive_summary: docIn.executive_summary || '',
        document_markdown: docIn.document_markdown || '',
        sources_used: Array.isArray(docIn.sources_used) ? docIn.sources_used : [],
        model: docIn.model || 'gemini-4-hydrogen',
        created_by: existingDoc?.created_by ?? docIn.created_by ?? actor?.id ?? null,
        created_by_name:
          existingDoc?.created_by_name || docIn.created_by_name || actorName,
        created_at: existingDoc?.created_at || now,
        updated_at: now,
      };
      docs = [savedDoc, ...docs.filter((d) => d.id !== savedDoc.id)].slice(0, 50);
    }

    if (patch.delete_document_id) {
      docs = docs.filter((d) => d.id !== patch.delete_document_id);
    }
    next.saved_documents = docs;

    return this.saveAcesProfile(next, actor);
  },

  // ---------------- SHARED INBOUND EMAILS (Cloudflare Email Routing) ----------------
  async listInboundEmails(): Promise<InboundEmail[]> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('inbound_emails')
        .select('*')
        .order('received_at', { ascending: false })
        .limit(200);
      if (!primary.error) {
        return ((primary.data || []) as InboundEmail[]).map((e) => ({
          ...e,
          cc: Array.isArray(e.cc) ? e.cc : [],
          attachments: Array.isArray(e.attachments) ? e.attachments : [],
        }));
      }
      // Graceful fallback when migration 006 has not been applied yet
      const fallback = await sb
        .from('csv_imports')
        .select('*')
        .eq('filename', '__aces_inbound_email__')
        .order('created_at', { ascending: false })
        .limit(200);
      if (fallback.error) throw new Error(fallback.error.message);
      return (fallback.data || [])
        .map((row) => {
          const rec = (row as { id: string; created_at: string; summary?: Record<string, unknown> })
            .summary as Partial<InboundEmail> | undefined;
          if (!rec || !rec.from_email) return null;
          return {
            id: (row as { id: string }).id,
            from_email: rec.from_email,
            from_name: rec.from_name || '',
            to_email: rec.to_email || '',
            cc: Array.isArray(rec.cc) ? rec.cc : [],
            reply_to: rec.reply_to || '',
            subject: rec.subject || '(No Subject)',
            text_body: rec.text_body || '',
            html_body: rec.html_body || '',
            snippet: rec.snippet || '',
            message_id: rec.message_id || '',
            in_reply_to: rec.in_reply_to || '',
            references_header: rec.references_header || '',
            attachments: Array.isArray(rec.attachments) ? rec.attachments : [],
            status: rec.status || 'unread',
            starred: Boolean(rec.starred),
            company_id: rec.company_id ?? null,
            contact_id: rec.contact_id ?? null,
            outreach_log_id: rec.outreach_log_id ?? null,
            assigned_to: rec.assigned_to ?? null,
            source: rec.source || 'cloudflare_worker',
            received_at: rec.received_at || (row as { created_at: string }).created_at,
            created_at: rec.created_at || (row as { created_at: string }).created_at,
          } satisfies InboundEmail;
        })
        .filter((x): x is InboundEmail => Boolean(x))
        .sort((a, b) => b.received_at.localeCompare(a.received_at));
    }
    return (readLocalDb().inbound_emails || []).sort((a, b) =>
      b.received_at.localeCompare(a.received_at)
    );
  },

  async findInboundEmailByMessageId(messageId: string): Promise<InboundEmail | null> {
    const clean = (messageId || '').trim();
    if (!clean) return null;
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('inbound_emails')
        .select('*')
        .eq('message_id', clean)
        .maybeSingle();
      if (!primary.error) {
        return (primary.data as InboundEmail | null) || null;
      }
      const all = await this.listInboundEmails();
      return all.find((e) => e.message_id === clean) || null;
    }
    return (readLocalDb().inbound_emails || []).find((e) => e.message_id === clean) || null;
  },

  async createInboundEmail(input: Omit<InboundEmail, 'id' | 'created_at'>): Promise<InboundEmail> {
    const now = new Date().toISOString();
    const receivedAt = input.received_at || now;
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('inbound_emails')
        .insert({ ...input, received_at: receivedAt })
        .select('*')
        .single();
      if (!primary.error) {
        const rec = primary.data as InboundEmail;
        return {
          ...rec,
          cc: Array.isArray(rec.cc) ? rec.cc : [],
          attachments: Array.isArray(rec.attachments) ? rec.attachments : [],
        };
      }
      const summaryPayload = {
        ...input,
        received_at: receivedAt,
        created_at: now,
      };
      const fallback = await sb
        .from('csv_imports')
        .insert({
          filename: '__aces_inbound_email__',
          imported_by: input.assigned_to || null,
          total_rows: 1,
          created_count: 1,
          duplicate_count: 0,
          error_count: 0,
          summary: summaryPayload,
        })
        .select('*')
        .single();
      if (fallback.error) throw new Error(fallback.error.message);
      return {
        ...input,
        id: (fallback.data as { id: string }).id,
        received_at: receivedAt,
        created_at: now,
      };
    }
    const store = readLocalDb();
    const created: InboundEmail = {
      ...input,
      id: genId(),
      received_at: receivedAt,
      created_at: now,
    };
    store.inbound_emails = [created, ...(store.inbound_emails || [])];
    writeLocalDb(store);
    return created;
  },

  async updateInboundEmail(id: string, patch: Partial<InboundEmail>): Promise<InboundEmail> {
    const cleanPatch = { ...patch };
    delete cleanPatch.id;
    delete cleanPatch.created_at;
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('inbound_emails')
        .update(cleanPatch)
        .eq('id', id)
        .select('*')
        .single();
      if (!primary.error) {
        const rec = primary.data as InboundEmail;
        return {
          ...rec,
          cc: Array.isArray(rec.cc) ? rec.cc : [],
          attachments: Array.isArray(rec.attachments) ? rec.attachments : [],
        };
      }
      const { data: existing, error: fetchErr } = await sb
        .from('csv_imports')
        .select('*')
        .eq('id', id)
        .eq('filename', '__aces_inbound_email__')
        .single();
      if (fetchErr || !existing) throw new Error(fetchErr?.message || 'Inbound email not found');
      const prev = ((existing as { summary?: Record<string, unknown> }).summary ||
        {}) as Partial<InboundEmail>;
      const merged: InboundEmail = {
        id,
        from_email: prev.from_email || '',
        from_name: prev.from_name || '',
        to_email: prev.to_email || '',
        cc: Array.isArray(prev.cc) ? prev.cc : [],
        reply_to: prev.reply_to || '',
        subject: prev.subject || '(No Subject)',
        text_body: prev.text_body || '',
        html_body: prev.html_body || '',
        snippet: prev.snippet || '',
        message_id: prev.message_id || '',
        in_reply_to: prev.in_reply_to || '',
        references_header: prev.references_header || '',
        attachments: Array.isArray(prev.attachments) ? prev.attachments : [],
        status: prev.status || 'unread',
        starred: Boolean(prev.starred),
        company_id: prev.company_id ?? null,
        contact_id: prev.contact_id ?? null,
        outreach_log_id: prev.outreach_log_id ?? null,
        assigned_to: prev.assigned_to ?? null,
        source: prev.source || 'cloudflare_worker',
        received_at: prev.received_at || (existing as { created_at: string }).created_at,
        created_at: prev.created_at || (existing as { created_at: string }).created_at,
        ...cleanPatch,
      };
      const { error: updErr } = await sb
        .from('csv_imports')
        .update({ summary: merged })
        .eq('id', id);
      if (updErr) throw new Error(updErr.message);
      return merged;
    }
    const store = readLocalDb();
    const list = store.inbound_emails || [];
    const idx = list.findIndex((e) => e.id === id);
    if (idx < 0) throw new Error('Inbound email not found');
    list[idx] = { ...list[idx], ...cleanPatch };
    store.inbound_emails = list;
    writeLocalDb(store);
    return list[idx];
  },

  async deleteInboundEmail(id: string): Promise<void> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb.from('inbound_emails').delete().eq('id', id);
      if (!primary.error) return;
      const fallback = await sb
        .from('csv_imports')
        .delete()
        .eq('id', id)
        .eq('filename', '__aces_inbound_email__');
      if (fallback.error) throw new Error(fallback.error.message);
      return;
    }
    const store = readLocalDb();
    store.inbound_emails = (store.inbound_emails || []).filter((e) => e.id !== id);
    writeLocalDb(store);
  },

  // ---------------- COMPANY INTEL & SAVED TOOL SNAPSHOTS ----------------
  async listCompanyIntel(): Promise<Record<string, CompanyIntelProfile>> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('company_intel')
        .select('company_id, data, updated_at');
      if (!primary.error) {
        const map: Record<string, CompanyIntelProfile> = {};
        for (const row of primary.data || []) {
          const r = row as {
            company_id: string;
            data?: Partial<CompanyIntelProfile>;
            updated_at: string;
          };
          if (!r.company_id) continue;
          map[r.company_id] = {
            ...(r.data || {}),
            company_id: r.company_id,
            updated_at: r.data?.updated_at || r.updated_at || new Date().toISOString(),
          };
        }
        return map;
      }

      // Graceful fallback when migration 007 has not been applied yet
      const fallback = await sb
        .from('csv_imports')
        .select('id, created_at, summary')
        .eq('filename', '__aces_company_intel__')
        .order('created_at', { ascending: false });
      if (fallback.error) throw new Error(fallback.error.message);
      const map: Record<string, CompanyIntelProfile> = {};
      for (const row of fallback.data || []) {
        const rec = (row as { id: string; created_at: string; summary?: Record<string, unknown> })
          .summary as Partial<CompanyIntelProfile> | undefined;
        if (!rec?.company_id || map[rec.company_id]) continue;
        map[rec.company_id] = {
          ...rec,
          company_id: rec.company_id,
          updated_at: rec.updated_at || (row as { created_at: string }).created_at,
        };
      }
      return map;
    }

    return readLocalDb().company_intel || {};
  },

  async getCompanyIntel(companyId: string): Promise<CompanyIntelProfile | null> {
    const all = await this.listCompanyIntel();
    return all[companyId] || null;
  },

  async upsertCompanyIntel(
    companyId: string,
    patch: {
      fit_check?: CompanyOfferFitCheck | null;
      lead_score?: LeadDecisionScore | null;
      deep_research?: {
        report: string;
        buying_signal_summary?: string;
        agent?: string;
        focus_prompt?: string;
      } | null;
      deal_coach_entry?: {
        prompt: string;
        response: string;
        model?: string;
        citations?: Array<{ title: string; url: string }>;
      };
      delete_deal_coach_id?: string;
      contact_search?: CompanyContactSearchResult | null;
      sequence?: FollowUpSequence | null;
      reply_analysis_entry?: {
        reply_excerpt: string;
        result: ReplyClassificationResult;
      };
      delete_reply_analysis_id?: string;
      outreach_draft?: Omit<SavedOutreachDraftIntel, 'saved_at' | 'saved_by' | 'saved_by_id'> | null;
      research_status?: 'draft' | 'in_progress' | 'ready';
    },
    actor?: { id?: string | null; name?: string }
  ): Promise<CompanyIntelProfile> {
    const now = new Date().toISOString();
    const existing = (await this.getCompanyIntel(companyId)) || {
      company_id: companyId,
      updated_at: now,
    };

    const meta = {
      saved_at: now,
      saved_by: actor?.name || 'ACES Team',
      saved_by_id: actor?.id ?? null,
    };

    const next: CompanyIntelProfile = {
      ...existing,
      company_id: companyId,
      updated_at: now,
    };

    if (patch.fit_check !== undefined) {
      if (patch.fit_check === null) {
        next.fit_check = null;
      } else {
        // Archive previous Fit Check summary into history so updates preserve timeline
        if (existing.fit_check?.data) {
          const prevEntry = {
            saved_at: existing.fit_check.saved_at,
            saved_by: existing.fit_check.saved_by,
            verdict: existing.fit_check.data.verdict,
            probability: existing.fit_check.data.can_aces_help_probability,
            recommended_service_line: existing.fit_check.data.recommended_service_line,
            honest_assessment: existing.fit_check.data.honest_assessment,
          };
          next.fit_check_history = [prevEntry, ...(existing.fit_check_history || [])].slice(0, 10);
        }
        next.fit_check = { ...meta, data: patch.fit_check };
      }
    }

    if (patch.lead_score !== undefined) {
      next.lead_score = patch.lead_score ? { ...meta, data: patch.lead_score } : null;
    }

    if (patch.deep_research !== undefined) {
      next.deep_research = patch.deep_research
        ? {
            ...meta,
            report: patch.deep_research.report,
            buying_signal_summary: patch.deep_research.buying_signal_summary || '',
            agent: patch.deep_research.agent || 'deep-research-preview-04-2026',
            focus_prompt: patch.deep_research.focus_prompt || '',
          }
        : null;
    }

    if (patch.deal_coach_entry) {
      const entry = {
        id: genId(),
        ...meta,
        prompt: patch.deal_coach_entry.prompt.trim(),
        response: patch.deal_coach_entry.response.trim(),
        model: patch.deal_coach_entry.model || 'gemini-4-hydrogen',
        citations: patch.deal_coach_entry.citations || [],
      };
      next.deal_coach_notes = [entry, ...(existing.deal_coach_notes || [])].slice(0, 20);
    }
    if (patch.delete_deal_coach_id) {
      next.deal_coach_notes = (next.deal_coach_notes || []).filter(
        (n) => n.id !== patch.delete_deal_coach_id
      );
    }

    if (patch.contact_search !== undefined) {
      next.contact_search = patch.contact_search ? { ...meta, data: patch.contact_search } : null;
    }

    if (patch.sequence !== undefined) {
      next.sequence = patch.sequence ? { ...meta, data: patch.sequence } : null;
    }

    if (patch.reply_analysis_entry) {
      const entry = {
        id: genId(),
        ...meta,
        reply_excerpt: patch.reply_analysis_entry.reply_excerpt.trim().slice(0, 1000),
        result: patch.reply_analysis_entry.result,
      };
      next.reply_analyses = [entry, ...(existing.reply_analyses || [])].slice(0, 20);
    }
    if (patch.delete_reply_analysis_id) {
      next.reply_analyses = (next.reply_analyses || []).filter(
        (r) => r.id !== patch.delete_reply_analysis_id
      );
    }

    if (patch.outreach_draft !== undefined) {
      if (
        patch.outreach_draft === null ||
        (!patch.outreach_draft.subject?.trim() && !patch.outreach_draft.body?.trim())
      ) {
        next.outreach_draft = null;
      } else {
        next.outreach_draft = {
          ...meta,
          opportunity_id: patch.outreach_draft.opportunity_id ?? null,
          contact_id: patch.outreach_draft.contact_id ?? null,
          channel: patch.outreach_draft.channel || 'email',
          service_line: patch.outreach_draft.service_line || 'annotation_data',
          tone: patch.outreach_draft.tone || 'founder_pitch',
          template_id: patch.outreach_draft.template_id || '',
          extra_instructions: patch.outreach_draft.extra_instructions || '',
          subject: (patch.outreach_draft.subject || '').trim(),
          body: patch.outreach_draft.body || '',
          pitch_summary: (patch.outreach_draft.pitch_summary || '').trim(),
          sent_from_email: (patch.outreach_draft.sent_from_email || '').trim().toLowerCase(),
          contact_methods: Array.isArray(patch.outreach_draft.contact_methods)
            ? patch.outreach_draft.contact_methods
            : [],
          model: patch.outreach_draft.model || '',
        };
      }
    }

    if (patch.research_status) {
      next.research_status = patch.research_status;
    }

    const sb = getSupabaseAdmin();
    if (sb) {
      const primary = await sb
        .from('company_intel')
        .upsert(
          {
            company_id: companyId,
            data: next,
            updated_by: actor?.id ?? null,
            updated_at: now,
          },
          { onConflict: 'company_id' }
        )
        .select('company_id, data, updated_at')
        .single();
      if (!primary.error) {
        return next;
      }

      // Graceful fallback when migration 007 has not been run yet
      const { data: rows } = await sb
        .from('csv_imports')
        .select('id, summary')
        .eq('filename', '__aces_company_intel__');
      const existingRow = (rows || []).find(
        (r) =>
          ((r as { summary?: { company_id?: string } }).summary?.company_id || '') === companyId
      ) as { id: string } | undefined;

      if (existingRow) {
        const { error: updErr } = await sb
          .from('csv_imports')
          .update({
            imported_by: actor?.id ?? null,
            summary: next,
          })
          .eq('id', existingRow.id);
        if (updErr) throw new Error(updErr.message);
      } else {
        const { error: insErr } = await sb.from('csv_imports').insert({
          filename: '__aces_company_intel__',
          imported_by: actor?.id ?? null,
          total_rows: 1,
          created_count: 1,
          duplicate_count: 0,
          error_count: 0,
          summary: next,
        });
        if (insErr) throw new Error(insErr.message);
      }
      return next;
    }

    const store = readLocalDb();
    store.company_intel = {
      ...(store.company_intel || {}),
      [companyId]: next,
    };
    writeLocalDb(store);
    return next;
  },

  // ---------------- WORKSPACE SETTINGS ----------------
  async getSettings(): Promise<WorkspaceSettings> {
    const sb = getSupabaseAdmin();
    if (sb) {
      const { data } = await sb
        .from('workspace_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      const base: WorkspaceSettings = data
        ? (data as WorkspaceSettings)
        : {
            id: 1,
            gemini_api_key: '',
            gemini_model: normalizeGeminiModel(process.env.GEMINI_MODEL),
            stale_stage_days: 10,
            allowed_domain: process.env.ALLOWED_EMAIL_DOMAIN || 'acesintelligence.xyz',
            updated_by: null,
            updated_at: new Date().toISOString(),
          };
      // If inbound_mail_secret column isn't migrated yet, read from fallback mail config row
      if (!base.inbound_mail_secret) {
        const { data: cfg } = await sb
          .from('csv_imports')
          .select('summary')
          .eq('filename', '__aces_mail_config__')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        const fallbackSecret = (
          (cfg as { summary?: { inbound_mail_secret?: string } } | null)?.summary
            ?.inbound_mail_secret || ''
        ).trim();
        if (fallbackSecret) {
          base.inbound_mail_secret = fallbackSecret;
        }
      }
      return base;
    }
    return readLocalDb().workspace_settings;
  },

  async updateSettings(
    patch: Partial<
      Pick<
        WorkspaceSettings,
        | 'gemini_api_key'
        | 'gemini_model'
        | 'apify_api_key'
        | 'meta_access_token'
        | 'meta_ig_business_id'
        | 'firecrawl_api_key'
        | 'inbound_mail_secret'
        | 'stale_stage_days'
        | 'allowed_domain'
        | 'updated_by'
      >
    >
  ): Promise<WorkspaceSettings> {
    const now = new Date().toISOString();
    const sb = getSupabaseAdmin();
    if (sb) {
      const current = await this.getSettings();
      const merged = {
        id: 1,
        gemini_api_key:
          patch.gemini_api_key !== undefined ? patch.gemini_api_key : current.gemini_api_key,
        gemini_model: normalizeGeminiModel(patch.gemini_model || current.gemini_model),
        apify_api_key:
          patch.apify_api_key !== undefined ? patch.apify_api_key : current.apify_api_key || '',
        meta_access_token:
          patch.meta_access_token !== undefined
            ? patch.meta_access_token
            : current.meta_access_token || '',
        meta_ig_business_id:
          patch.meta_ig_business_id !== undefined
            ? patch.meta_ig_business_id
            : current.meta_ig_business_id || '',
        firecrawl_api_key:
          patch.firecrawl_api_key !== undefined
            ? patch.firecrawl_api_key
            : current.firecrawl_api_key || '',
        inbound_mail_secret:
          patch.inbound_mail_secret !== undefined
            ? patch.inbound_mail_secret
            : current.inbound_mail_secret || '',
        stale_stage_days: patch.stale_stage_days ?? current.stale_stage_days ?? 10,
        allowed_domain: (patch.allowed_domain || current.allowed_domain || 'acesintelligence.xyz').toLowerCase(),
        updated_by: patch.updated_by ?? current.updated_by,
        updated_at: now,
      };
      const { data, error } = await sb
        .from('workspace_settings')
        .upsert(merged, { onConflict: 'id' })
        .select('*')
        .single();
      if (!error) return data as WorkspaceSettings;

      // Graceful fallback if optional migration columns (003/006) are not yet applied in Supabase
      if (/column|schema cache/i.test(error.message)) {
        if (patch.inbound_mail_secret !== undefined) {
          await sb.from('csv_imports').delete().eq('filename', '__aces_mail_config__');
          if (patch.inbound_mail_secret.trim()) {
            await sb.from('csv_imports').insert({
              filename: '__aces_mail_config__',
              imported_by: patch.updated_by ?? current.updated_by ?? null,
              total_rows: 1,
              created_count: 1,
              duplicate_count: 0,
              error_count: 0,
              summary: {
                inbound_mail_secret: patch.inbound_mail_secret.trim(),
                updated_at: now,
              },
            });
          }
        }
        const coreMerged = {
          id: 1,
          gemini_api_key: merged.gemini_api_key,
          gemini_model: merged.gemini_model,
          stale_stage_days: merged.stale_stage_days,
          allowed_domain: merged.allowed_domain,
          updated_by: merged.updated_by,
          updated_at: merged.updated_at,
        };
        const retry = await sb
          .from('workspace_settings')
          .upsert(coreMerged, { onConflict: 'id' })
          .select('*')
          .single();
        if (retry.error) throw new Error(retry.error.message);
        return {
          ...(retry.data as WorkspaceSettings),
          inbound_mail_secret: merged.inbound_mail_secret,
        };
      }
      throw new Error(error.message);
    }

    const store = readLocalDb();
    store.workspace_settings = {
      ...store.workspace_settings,
      ...patch,
      updated_at: now,
    };
    writeLocalDb(store);
    return store.workspace_settings;
  },

  async getEffectiveInboundMailSecret(): Promise<string> {
    const settings = await this.getSettings();
    return (
      (settings.inbound_mail_secret || '').trim() ||
      (process.env.INBOUND_MAIL_SECRET || '').trim()
    );
  },

  async getEffectiveGeminiConfig(): Promise<{ apiKey: string; model: string }> {
    const settings = await this.getSettings();
    const apiKey = (settings.gemini_api_key || '').trim() || (process.env.GEMINI_API_KEY || '').trim();
    const model = normalizeGeminiModel(settings.gemini_model || process.env.GEMINI_MODEL);
    return { apiKey, model };
  },

  async getEffectiveScraperConfig(): Promise<{
    geminiApiKey: string;
    geminiModel: string;
    metaAccessToken: string;
    metaIgBusinessId: string;
    apifyApiKey: string;
    firecrawlApiKey: string;
  }> {
    const settings = await this.getSettings();
    return {
      geminiApiKey:
        (settings.gemini_api_key || '').trim() || (process.env.GEMINI_API_KEY || '').trim(),
      geminiModel: normalizeGeminiModel(settings.gemini_model || process.env.GEMINI_MODEL),
      metaAccessToken:
        (settings.meta_access_token || '').trim() || (process.env.META_ACCESS_TOKEN || '').trim(),
      metaIgBusinessId:
        (settings.meta_ig_business_id || '').trim() ||
        (process.env.META_IG_BUSINESS_ID || '').trim(),
      apifyApiKey:
        (settings.apify_api_key || '').trim() || (process.env.APIFY_API_TOKEN || '').trim(),
      firecrawlApiKey:
        (settings.firecrawl_api_key || '').trim() || (process.env.FIRECRAWL_API_KEY || '').trim(),
    };
  },
};
