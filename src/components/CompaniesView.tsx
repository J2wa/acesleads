'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Gauge,
  Globe,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import BatchLeadScorePanel from './BatchLeadScorePanel';
import SourceEvidenceBox from './SourceEvidenceBox';
import { postScrapeJson } from '@/lib/scrape-client';
import { formatPostedDate } from '@/lib/source-evidence';
import { getCompanyWorkflowInfo, type CompanyWorkflowInfo } from '@/lib/workflow';
import {
  addDaysIsoDate,
  CHANNEL_LABEL_MAP,
  FIT_TIERS,
  formatCurrency,
  formatRelativeDate,
  LEAD_SOURCES,
  normalizeDomain,
  normalizeEmail,
  OUTREACH_CHANNELS,
  parseCsv,
  ROLE_LABELS,
  SERVICE_LINE_MAP,
  SERVICE_LINES,
  toCsv,
  todayIsoDate,
} from '@/lib/constants';
import {
  ACES_MASTER_TEMPLATE_CSV,
  type BatchColumnMap,
  buildBatchRowsFromParsedCsv,
  detectBatchCsvColumns,
  inferServiceFitFromBatchRow,
  normalizePriority,
  parseKeyContactsOrTitles,
} from '@/lib/csv-batch';
import type {
  BatchLeadScoreItem,
  Company,
  Contact,
  FitTier,
  Opportunity,
  OutreachChannel,
  OutreachLog,
  PartnerRecord,
  SafeWorkspaceSettings,
  ScrapedWebsiteResult,
  ScrapePlatform,
  ServiceLine,
  SocialScrapeProviderPreference,
  TeamMember,
  TemplateServiceLine,
} from '@/lib/types';

interface CompaniesViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  partners: PartnerRecord[];
  hasGeminiKey: boolean;
  settings: SafeWorkspaceSettings;
  onOpenCompany: (companyId: string) => void;
  onGoToHunter: () => void;
  onOpenComposer: (
    companyId?: string,
    opportunityId?: string,
    initialDraft?: {
      channel?: OutreachChannel;
      subject?: string;
      body?: string;
      pitchSummary?: string;
      serviceLine?: TemplateServiceLine;
    }
  ) => void;
  onMoveToPipeline?: (company: Company) => Promise<void>;
  onCreateCompany: (payload: Record<string, unknown>) => Promise<{
    company?: Company;
    contact?: Contact | null;
    opportunity?: Opportunity | null;
  } | void>;
  onUpdateCompanyOwner: (id: string, ownerId: string | null) => Promise<void>;
  onBulkUpdateCompanies?: (
    updates: Array<{ id: string; patch: Partial<Company> }>
  ) => Promise<void>;
  onBatchAssignCompanies: (
    ids: string[],
    ownerId: string | null,
    includeOpportunities: boolean
  ) => Promise<void>;
  onBatchDeleteCompanies: (ids: string[]) => Promise<void>;
  onImportCsv: (payload: Record<string, unknown>) => Promise<{
    createdCount: number;
    mergedCount: number;
    duplicateCount: number;
    contactsCreatedCount?: number;
    opportunitiesCreatedCount?: number;
    errorCount: number;
  }>;
  onToast: (msg: string, isError?: boolean) => void;
}

const EMPTY_COL_MAP: BatchColumnMap = {
  external_id: -1,
  name: -1,
  industry: -1,
  priority: -1,
  region: -1,
  recent_funding: -1,
  funding_date: -1,
  key_contacts_or_titles: -1,
  website: -1,
  buying_signal: -1,
  proposed_pitch: -1,
  outreach_wave: -1,
  source: -1,
  service_fit: -1,
  contact_name: -1,
  contact_role: -1,
  contact_email: -1,
  contact_linkedin: -1,
  notes: -1,
};

export default function CompaniesView({
  currentUser,
  team,
  companies,
  contacts,
  opportunities,
  outreachLogs,
  partners,
  hasGeminiKey,
  settings,
  onOpenCompany,
  onGoToHunter,
  onOpenComposer,
  onMoveToPipeline,
  onCreateCompany,
  onUpdateCompanyOwner,
  onBulkUpdateCompanies,
  onBatchAssignCompanies,
  onBatchDeleteCompanies,
  onImportCsv,
  onToast,
}: CompaniesViewProps) {
  const [listScope, setListScope] = useState<'active' | 'archived' | 'all'>('active');
  const [movingPipelineId, setMovingPipelineId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [waveFilter, setWaveFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');

  const [batchScoring, setBatchScoring] = useState(false);
  const [batchScoreOpen, setBatchScoreOpen] = useState(false);
  const [batchScoreError, setBatchScoreError] = useState('');
  const [batchScoreResults, setBatchScoreResults] = useState<BatchLeadScoreItem[]>([]);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showScrapeModal, setShowScrapeModal] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [showGuide, setShowGuide] = useState(true);

  // Add Company manual form
  const [name, setName] = useState('');
  const [website, setWebsite] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [facebookUrl, setFacebookUrl] = useState('');
  const [xUrl, setXUrl] = useState('');
  const [industry, setIndustry] = useState('');
  const [region, setRegion] = useState('');
  const [priority, setPriority] = useState<'' | 'P0' | 'P1' | 'P2'>('');
  const [recentFunding, setRecentFunding] = useState('');
  const [fundingDate, setFundingDate] = useState('');
  const [outreachWave, setOutreachWave] = useState('');
  const [source, setSource] = useState<string>('Vendor Call / RFP');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourcePostTitle, setSourcePostTitle] = useState('');
  const [sourcePostExcerpt, setSourcePostExcerpt] = useState('');
  const [sourcePostedAt, setSourcePostedAt] = useState('');
  const [dateFound, setDateFound] = useState(todayIsoDate());
  const [buyingSignal, setBuyingSignal] = useState('');
  const [proposedPitch, setProposedPitch] = useState('');
  const [serviceFit, setServiceFit] = useState<ServiceLine[]>(['annotation_data']);
  const [fitTier, setFitTier] = useState<FitTier>('high');
  const [ownerId, setOwnerId] = useState(currentUser.id);
  const [contactName, setContactName] = useState('');
  const [contactRole, setContactRole] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactLinkedin, setContactLinkedin] = useState('');
  const [contactWhatsapp, setContactWhatsapp] = useState('');
  const [alsoCreateOpp, setAlsoCreateOpp] = useState(false);
  const [oppTitle, setOppTitle] = useState('');
  const [oppValue, setOppValue] = useState('25000');
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [autofilling, setAutofilling] = useState(false);
  const [autofillErr, setAutofillErr] = useState('');
  const [autofillMeta, setAutofillMeta] = useState<{
    filledCount: number;
    grounded: boolean;
    liveCrawled: boolean;
    model: string;
    citations: Array<{ title: string; url: string }>;
  } | null>(null);

  // Web / Instagram / Facebook Scraper state
  const [scrapePlatform, setScrapePlatform] = useState<ScrapePlatform>('website');
  const [scrapeUrl, setScrapeUrl] = useState('');
  const [scrapePastedText, setScrapePastedText] = useState('');
  const [scrapeProvider, setScrapeProvider] =
    useState<SocialScrapeProviderPreference>('auto_free_first');
  const [scraping, setScraping] = useState(false);
  const [scrapeErr, setScrapeErr] = useState('');
  const [scrapedResult, setScrapedResult] = useState<ScrapedWebsiteResult | null>(null);
  const [draftChannel, setDraftChannel] = useState<OutreachChannel>('email');
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [savingScraped, setSavingScraped] = useState(false);

  // Batch CSV Import state
  const [csvFilename, setCsvFilename] = useState('');
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [colMap, setColMap] = useState<BatchColumnMap>(EMPTY_COL_MAP);
  const [isAcesMaster, setIsAcesMaster] = useState(false);
  const [showColumnMapper, setShowColumnMapper] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [dupStrategy, setDupStrategy] = useState<'skip' | 'merge'>('skip');
  const [assignmentMode, setAssignmentMode] = useState<'single' | 'round_robin'>('single');
  const [batchOwnerId, setBatchOwnerId] = useState(currentUser.id);
  const [csvCreateOpps, setCsvCreateOpps] = useState(false);
  const [csvQualifyP0, setCsvQualifyP0] = useState(true);
  const [importing, setImporting] = useState(false);

  // Batch selection & table bulk actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkOwnerId, setBulkOwnerId] = useState<string>(currentUser.id);
  const [bulkIncludeOpps, setBulkIncludeOpps] = useState(true);
  const [bulkBusy, setBulkBusy] = useState(false);

  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const activeTeam = useMemo(() => team.filter((m) => m.active), [team]);
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);

  const workflowByCompany = useMemo(() => {
    const map = new Map<string, CompanyWorkflowInfo>();
    for (const c of companies) {
      map.set(c.id, getCompanyWorkflowInfo(c, opportunities, outreachLogs, partners));
    }
    return map;
  }, [companies, opportunities, outreachLogs, partners]);

  const scopeCounts = useMemo(() => {
    let active = 0;
    let archived = 0;
    for (const c of companies) {
      const wf = workflowByCompany.get(c.id);
      if (wf?.archivedFromCompanyList) archived++;
      else active++;
    }
    return { active, archived, all: companies.length };
  }, [companies, workflowByCompany]);

  const distinctWaves = useMemo(() => {
    const set = new Set<string>();
    for (const c of companies) {
      if (c.outreach_wave?.trim()) set.add(c.outreach_wave.trim());
    }
    return Array.from(set).sort();
  }, [companies]);

  const existingDomainMap = useMemo(
    () => new Map(companies.filter((c) => c.domain).map((c) => [normalizeDomain(c.domain), c])),
    [companies]
  );
  const existingEmailSet = useMemo(
    () => new Set(contacts.filter((c) => c.email).map((c) => normalizeEmail(c.email))),
    [contacts]
  );

  const latestOutreachByCompany = useMemo(() => {
    const map = new Map<string, OutreachLog>();
    for (const log of outreachLogs) {
      const prev = map.get(log.company_id);
      if (!prev || log.sent_at > prev.sent_at) {
        map.set(log.company_id, log);
      }
    }
    return map;
  }, [outreachLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      const wf = workflowByCompany.get(c.id);
      if (listScope === 'active' && wf?.archivedFromCompanyList) return false;
      if (listScope === 'archived' && !wf?.archivedFromCompanyList) return false;
      if (ownerFilter !== 'all' && c.owner_id !== ownerFilter) return false;
      if (sourceFilter !== 'all' && c.source !== sourceFilter) return false;
      if (priorityFilter !== 'all' && (c.priority || '') !== priorityFilter) return false;
      if (waveFilter !== 'all' && (c.outreach_wave || '') !== waveFilter) return false;
      if (serviceFilter !== 'all' && !c.service_fit.includes(serviceFilter as ServiceLine)) {
        return false;
      }
      if (q) {
        const hay = `${c.name} ${c.domain} ${c.industry} ${c.buying_signal} ${c.proposed_pitch} ${c.region} ${c.recent_funding || ''} ${c.outreach_wave || ''} ${c.source_url || ''} ${c.source_post_title || ''} ${c.source_post_excerpt || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    companies,
    workflowByCompany,
    listScope,
    ownerFilter,
    sourceFilter,
    priorityFilter,
    waveFilter,
    serviceFilter,
    search,
  ]);

  function canDeleteCompany(company: Company) {
    return canAssign || !company.owner_id || company.owner_id === currentUser.id;
  }

  const selectableCompanies = useMemo(
    () => filtered.filter((c) => canAssign || !c.owner_id || c.owner_id === currentUser.id),
    [filtered, canAssign, currentUser.id]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    selectableCompanies.length > 0 &&
    selectableCompanies.every((c) => selectedSet.has(c.id));

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableCompanies.map((c) => c.id));
    }
  }

  async function handleBulkAssign() {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      await onBatchAssignCompanies(selectedIds, bulkOwnerId || null, bulkIncludeOpps);
      setSelectedIds([]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch assignment failed.', true);
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    const count = selectedIds.length;
    if (
      !window.confirm(
        `Delete ${count} selected compan${count === 1 ? 'y' : 'ies'}? All linked contacts, pipeline opportunities, and outreach logs for these companies will also be permanently deleted.`
      )
    ) {
      return;
    }
    setBulkBusy(true);
    try {
      await onBatchDeleteCompanies(selectedIds);
      setSelectedIds([]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch deletion failed.', true);
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleSingleDelete(company: Company) {
    if (
      !window.confirm(
        `Delete "${company.name}"? All linked contacts, pipeline opportunities, and outreach logs for this company will also be permanently deleted.`
      )
    ) {
      return;
    }
    setBulkBusy(true);
    try {
      await onBatchDeleteCompanies([company.id]);
      setSelectedIds((prev) => prev.filter((id) => id !== company.id));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete company.', true);
    } finally {
      setBulkBusy(false);
    }
  }

  // Live duplicate checks on Add Company form
  const liveDupCompany = useMemo(() => {
    const d = normalizeDomain(website);
    return d ? existingDomainMap.get(d) || null : null;
  }, [website, existingDomainMap]);

  const liveDupEmail = useMemo(() => {
    const em = normalizeEmail(contactEmail);
    return em ? existingEmailSet.has(em) : false;
  }, [contactEmail, existingEmailSet]);

  function toggleServiceFit(id: ServiceLine) {
    setServiceFit((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function resetManualForm() {
    setName('');
    setWebsite('');
    setInstagramUrl('');
    setFacebookUrl('');
    setXUrl('');
    setIndustry('');
    setRegion('');
    setPriority('');
    setRecentFunding('');
    setFundingDate('');
    setOutreachWave('');
    setSource('Vendor Call / RFP');
    setSourceUrl('');
    setSourcePostTitle('');
    setSourcePostExcerpt('');
    setSourcePostedAt('');
    setDateFound(todayIsoDate());
    setBuyingSignal('');
    setProposedPitch('');
    setServiceFit(['annotation_data']);
    setFitTier('high');
    setOwnerId(currentUser.id);
    setContactName('');
    setContactRole('');
    setContactEmail('');
    setContactLinkedin('');
    setContactWhatsapp('');
    setAlsoCreateOpp(true);
    setOppTitle('');
    setOppValue('25000');
    setFormErr('');
    setAutofillErr('');
    setAutofillMeta(null);
  }

  async function handleAutofillCompany() {
    const linkCandidate =
      website.trim() ||
      xUrl.trim() ||
      instagramUrl.trim() ||
      facebookUrl.trim() ||
      sourceUrl.trim();
    if (!name.trim() && !linkCandidate) {
      setAutofillErr('Enter a Company Name or paste a link first, then click AI Autofill.');
      return;
    }

    setAutofilling(true);
    setAutofillErr('');
    setFormErr('');
    try {
      const res = await fetch('/api/ai/autofill-company', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_name: name.trim() || undefined,
          url: linkCandidate || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        autofill?: {
          name?: string;
          website?: string;
          instagram_url?: string;
          facebook_url?: string;
          x_url?: string;
          industry?: string;
          region?: string;
          priority?: '' | 'P0' | 'P1' | 'P2';
          recent_funding?: string;
          funding_date?: string;
          source?: string;
          source_url?: string;
          source_post_title?: string;
          source_post_excerpt?: string;
          source_posted_at?: string;
          service_fit?: ServiceLine[];
          fit_tier?: FitTier;
          buying_signal?: string;
          proposed_pitch?: string;
          primary_contact?: {
            full_name?: string;
            role?: string;
            email?: string;
            linkedin_url?: string;
            whatsapp?: string;
          };
          recommended_opp_title?: string;
          recommended_opp_value?: number;
        };
        citations?: Array<{ title: string; url: string }>;
        grounded?: boolean;
        live_crawled?: boolean;
        model?: string;
      };
      if (!res.ok || !json.autofill) {
        setAutofillErr(json.error || 'AI autofill failed.');
        return;
      }

      const af = json.autofill;
      let filled = 0;

      if (af.name && !name.trim()) {
        setName(af.name);
        filled++;
      }
      if (af.website) {
        setWebsite(af.website);
        filled++;
      } else if (
        linkCandidate &&
        /(?:x\.com|twitter\.com|instagram\.com|instagr\.am|facebook\.com|fb\.com|linkedin\.com)\//i.test(
          website.trim()
        )
      ) {
        // User pasted a social link into the Link box and no separate official website was found
        setWebsite('');
      }
      if (af.instagram_url) {
        setInstagramUrl(af.instagram_url);
        filled++;
      }
      if (af.facebook_url) {
        setFacebookUrl(af.facebook_url);
        filled++;
      }
      if (af.x_url) {
        setXUrl(af.x_url);
        filled++;
      }
      if (af.industry) {
        setIndustry(af.industry);
        filled++;
      }
      if (af.region) {
        setRegion(af.region);
        filled++;
      }
      if (af.priority) {
        setPriority(af.priority);
        filled++;
      }
      if (af.recent_funding) {
        setRecentFunding(af.recent_funding);
        filled++;
      }
      if (af.funding_date) {
        setFundingDate(af.funding_date);
        filled++;
      }
      if (af.source) {
        setSource(af.source);
        filled++;
      }
      if (af.source_url) {
        setSourceUrl(af.source_url);
        filled++;
      }
      if (af.source_post_title) {
        setSourcePostTitle(af.source_post_title);
        filled++;
      }
      if (af.source_post_excerpt) {
        setSourcePostExcerpt(af.source_post_excerpt);
        filled++;
      }
      if (af.source_posted_at) {
        setSourcePostedAt(af.source_posted_at);
        filled++;
      }
      if (af.service_fit && af.service_fit.length > 0) {
        setServiceFit(af.service_fit);
        filled++;
      }
      if (af.fit_tier) {
        setFitTier(af.fit_tier);
        filled++;
      }
      if (af.buying_signal) {
        setBuyingSignal(af.buying_signal);
        filled++;
      }
      if (af.proposed_pitch) {
        setProposedPitch(af.proposed_pitch);
        filled++;
      }
      if (af.primary_contact) {
        if (af.primary_contact.full_name) {
          setContactName(af.primary_contact.full_name);
          filled++;
        }
        if (af.primary_contact.role) {
          setContactRole(af.primary_contact.role);
          filled++;
        }
        if (af.primary_contact.email) {
          setContactEmail(af.primary_contact.email);
          filled++;
        }
        if (af.primary_contact.linkedin_url) {
          setContactLinkedin(af.primary_contact.linkedin_url);
          filled++;
        }
        if (af.primary_contact.whatsapp) {
          setContactWhatsapp(af.primary_contact.whatsapp);
        }
      }
      if (af.recommended_opp_title) {
        setOppTitle(af.recommended_opp_title);
      }
      if (af.recommended_opp_value) {
        setOppValue(String(af.recommended_opp_value));
      }

      setAutofillMeta({
        filledCount: filled,
        grounded: Boolean(json.grounded),
        liveCrawled: Boolean(json.live_crawled),
        model: json.model || 'gemini',
        citations: json.citations || [],
      });
      onToast(
        `AI Search autofilled ${filled} field${filled === 1 ? '' : 's'} for ${af.name || name || 'company'}. Review & save!`
      );
    } catch {
      setAutofillErr('Network error while running AI Search autofill.');
    } finally {
      setAutofilling(false);
    }
  }

  async function handleSaveCompany(e: React.FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!name.trim()) {
      setFormErr('Company name is required.');
      return;
    }
    setSaving(true);
    try {
      await onCreateCompany({
        name: name.trim(),
        website: website.trim(),
        instagram_url: instagramUrl.trim(),
        facebook_url: facebookUrl.trim(),
        x_url: xUrl.trim(),
        industry: industry.trim(),
        region: region.trim(),
        priority,
        recent_funding: recentFunding.trim(),
        funding_date: fundingDate.trim(),
        outreach_wave: outreachWave.trim(),
        source,
        source_url: sourceUrl.trim(),
        source_post_title: sourcePostTitle.trim(),
        source_post_excerpt: sourcePostExcerpt.trim(),
        source_posted_at: sourcePostedAt.trim(),
        date_found: dateFound,
        buying_signal: buyingSignal.trim(),
        proposed_pitch: proposedPitch.trim(),
        service_fit: serviceFit,
        fit_tier: fitTier,
        owner_id: canAssign ? ownerId : currentUser.id,
        initial_contact:
          contactName.trim() || contactEmail.trim() || contactWhatsapp.trim()
            ? {
                full_name: contactName.trim(),
                role: contactRole.trim(),
                email: contactEmail.trim(),
                linkedin_url: contactLinkedin.trim(),
                whatsapp: contactWhatsapp.trim(),
              }
            : undefined,
        create_opportunity: alsoCreateOpp
          ? {
              title: oppTitle.trim() || `${name.trim()} — ACES Pilot`,
              service_line: serviceFit[0] || 'annotation_data',
              estimated_value: Number(oppValue || 0),
              next_action: proposedPitch.trim()
                ? `Pitch: ${proposedPitch.trim()}`
                : 'Qualify buying signal & send tailored outreach',
              next_action_date: addDaysIsoDate(1),
            }
          : undefined,
      });
      setShowAddModal(false);
      resetManualForm();
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Could not save company.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRunScrape(e: React.FormEvent) {
    e.preventDefault();
    if (!scrapeUrl.trim() && !scrapePastedText.trim()) return;
    setScrapeErr('');
    setScrapedResult(null);
    setScraping(true);
    try {
      const res = await postScrapeJson<{ result: ScrapedWebsiteResult }>('/api/ai/scrape', {
        url: scrapeUrl.trim(),
        platform: scrapePlatform,
        pastedText: scrapePastedText.trim() || undefined,
        providerPreference: scrapeProvider,
      });
      if (!res.ok) {
        setScrapeErr(res.error);
        return;
      }
      const result = res.data.result;
      setScrapedResult(result);
      setDraftChannel(result.draft_outreach?.channel || 'email');
      setDraftSubject(result.draft_outreach?.subject || '');
      setDraftBody(result.draft_outreach?.body || '');
    } finally {
      setScraping(false);
    }
  }

  function transferScrapedToForm() {
    if (!scrapedResult) return;
    setName(scrapedResult.company_name);
    setWebsite(
      scrapedResult.external_website ||
        (scrapedResult.domain ? `https://${scrapedResult.domain}` : '')
    );
    setInstagramUrl(scrapedResult.instagram_url || '');
    setFacebookUrl(scrapedResult.facebook_url || '');
    setXUrl(scrapedResult.x_url || '');
    setIndustry(scrapedResult.industry);
    setRegion(scrapedResult.region);
    setPriority(scrapedResult.priority || '');
    setRecentFunding(scrapedResult.recent_funding || '');
    setFundingDate(scrapedResult.funding_date || '');
    setSource(
      scrapedResult.platform === 'instagram'
        ? 'Instagram'
        : scrapedResult.platform === 'facebook'
          ? 'Facebook'
          : scrapedResult.platform === 'x'
            ? 'X (Twitter)'
            : 'Web Scraper'
    );
    setSourceUrl(scrapedResult.source_url || scrapedResult.url);
    setSourcePostTitle(scrapedResult.source_post_title || '');
    setSourcePostExcerpt(scrapedResult.source_post_excerpt || '');
    setSourcePostedAt(scrapedResult.source_posted_at || '');
    setDateFound(todayIsoDate());
    setBuyingSignal(scrapedResult.buying_signal);
    setProposedPitch(scrapedResult.proposed_pitch);
    setServiceFit(
      scrapedResult.service_fit.length > 0 ? scrapedResult.service_fit : ['annotation_data']
    );
    setFitTier(scrapedResult.fit_tier || 'medium');
    const firstContact = scrapedResult.contacts[0];
    setContactName(firstContact?.full_name || '');
    setContactRole(firstContact?.role || '');
    setContactEmail(firstContact?.email || scrapedResult.emails[0] || '');
    setContactLinkedin(firstContact?.linkedin_url || scrapedResult.linkedin_urls[0] || '');
    setContactWhatsapp(firstContact?.whatsapp || scrapedResult.phones[0] || '');
    setOppTitle(scrapedResult.recommended_opp_title || `${scrapedResult.company_name} — ACES Pilot`);
    setOppValue(String(scrapedResult.recommended_opp_value || 25000));
    setShowScrapeModal(false);
    setShowAddModal(true);
  }

  async function handleCopyScrapeDraft() {
    const text = draftSubject ? `Subject: ${draftSubject}\n\n${draftBody}` : draftBody;
    await navigator.clipboard.writeText(text);
    onToast('Copied auto-drafted outreach message to clipboard.');
  }

  async function handleSaveScrapedAndOpenPitch() {
    if (!scrapedResult) return;
    setSavingScraped(true);
    setScrapeErr('');
    try {
      const req = scrapedResult.scraping_requirements;
      const notesLines = [
        `[Scraped via ${scrapedResult.platform.toUpperCase()} · ${scrapedResult.providers_used.join(', ')}]`,
        req?.data_needs_summary ? `Requirements: ${req.data_needs_summary}` : '',
        req?.target_roles?.length ? `Target Roles: ${req.target_roles.join(', ')}` : '',
        req?.follow_up_research?.length
          ? `Follow-Up Research:\n- ${req.follow_up_research.join('\n- ')}`
          : '',
        req?.missing_fields?.length ? `Missing Fields: ${req.missing_fields.join(', ')}` : '',
      ].filter(Boolean);

      const created = await onCreateCompany({
        name: scrapedResult.company_name,
        website:
          scrapedResult.external_website ||
          (scrapedResult.domain ? `https://${scrapedResult.domain}` : ''),
        instagram_url: scrapedResult.instagram_url || '',
        facebook_url: scrapedResult.facebook_url || '',
        x_url: scrapedResult.x_url || '',
        industry: scrapedResult.industry || '',
        region: scrapedResult.region || '',
        company_size: scrapedResult.company_size || '',
        priority: scrapedResult.priority || '',
        recent_funding: scrapedResult.recent_funding || '',
        funding_date: scrapedResult.funding_date || '',
        source:
          scrapedResult.platform === 'instagram'
            ? 'Instagram'
            : scrapedResult.platform === 'facebook'
              ? 'Facebook'
              : scrapedResult.platform === 'x'
                ? 'X (Twitter)'
                : 'Web Scraper',
        source_url: scrapedResult.source_url || scrapedResult.url,
        source_post_title: scrapedResult.source_post_title || '',
        source_post_excerpt: scrapedResult.source_post_excerpt || '',
        source_posted_at: scrapedResult.source_posted_at || '',
        date_found: todayIsoDate(),
        buying_signal: scrapedResult.buying_signal,
        proposed_pitch: scrapedResult.proposed_pitch,
        service_fit:
          scrapedResult.service_fit.length > 0 ? scrapedResult.service_fit : ['annotation_data'],
        fit_tier: scrapedResult.fit_tier || 'medium',
        owner_id: currentUser.id,
        notes: notesLines.join('\n'),
        initial_contacts: scrapedResult.contacts,
        create_opportunity: {
          title: scrapedResult.recommended_opp_title || `${scrapedResult.company_name} — ACES Pilot`,
          service_line: scrapedResult.service_fit[0] || 'annotation_data',
          estimated_value: scrapedResult.recommended_opp_value || 25000,
          next_action:
            scrapedResult.recommended_next_action ||
            `Send ${draftChannel} outreach & confirm decision-maker`,
          next_action_date: addDaysIsoDate(1),
        },
      });

      const savedCompanyId = created?.company?.id;
      const savedOppId = created?.opportunity?.id;
      setShowScrapeModal(false);
      if (savedCompanyId) {
        onOpenComposer(savedCompanyId, savedOppId, {
          channel: draftChannel,
          subject: draftSubject,
          body: draftBody,
          pitchSummary: scrapedResult.draft_outreach?.pitch_summary || '',
          serviceLine: scrapedResult.service_fit[0] || 'annotation_data',
        });
      }
    } catch (err) {
      setScrapeErr(err instanceof Error ? err.message : 'Failed to save scraped prospect.');
    } finally {
      setSavingScraped(false);
    }
  }

  function transferManualScrapeFallback() {
    resetManualForm();
    const raw = scrapeUrl.trim();
    const cleanHandle = raw
      .replace(/^https?:\/\/(www\.|mobile\.)?(instagram\.com|facebook\.com|fb\.com|x\.com|twitter\.com)\//i, '')
      .replace(/^@/, '')
      .split(/[/?#]/)[0];

    if (scrapePlatform === 'instagram') {
      const igUrl = raw.includes('instagram.com')
        ? raw
        : cleanHandle
          ? `https://www.instagram.com/${cleanHandle}/`
          : '';
      setName(cleanHandle || '');
      setInstagramUrl(igUrl);
      setSource('Instagram');
      setSourceUrl(igUrl);
    } else if (scrapePlatform === 'facebook') {
      const fbUrl = raw.includes('facebook.com') || raw.includes('fb.com')
        ? raw
        : cleanHandle
          ? `https://www.facebook.com/${cleanHandle}`
          : '';
      setName(cleanHandle || '');
      setFacebookUrl(fbUrl);
      setSource('Facebook');
      setSourceUrl(fbUrl);
    } else if (scrapePlatform === 'x') {
      const resolvedX = /(?:x\.com|twitter\.com)\//i.test(raw)
        ? raw.replace(/^https?:\/\/(?:www\.|mobile\.)?twitter\.com/i, 'https://x.com')
        : cleanHandle
          ? `https://x.com/${cleanHandle}`
          : '';
      setName(cleanHandle || '');
      setXUrl(cleanHandle ? `https://x.com/${cleanHandle}` : resolvedX);
      setSource('X (Twitter)');
      setSourceUrl(resolvedX);
    } else {
      const domain = normalizeDomain(raw);
      setName(domain ? domain.split('.')[0] : '');
      setWebsite(raw);
      setSource('Web Scraper');
      setSourceUrl(raw);
    }

    if (scrapePastedText.trim()) {
      setBuyingSignal(scrapePastedText.trim());
    }
    setShowScrapeModal(false);
    setShowAddModal(true);
  }

  function loadCsvFile(file: File) {
    setCsvFilename(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseCsv(text);
      setCsvHeaders(parsed.headers);
      setCsvRows(parsed.rows);

      const detected = detectBatchCsvColumns(parsed.headers);
      setColMap(detected.colMap);
      setIsAcesMaster(detected.isAcesMasterFormat);
      setShowColumnMapper(!detected.isAcesMasterFormat);
      setCsvCreateOpps(true);
    };
    reader.readAsText(file);
  }

  function handleCsvFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) loadCsvFile(file);
  }

  function handleCsvDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadCsvFile(file);
  }

  const parsedBatchRows = useMemo(() => {
    if (csvRows.length === 0) return [];
    return buildBatchRowsFromParsedCsv(csvRows, colMap);
  }, [csvRows, colMap]);

  const csvPreviewStats = useMemo(() => {
    if (parsedBatchRows.length === 0) {
      return {
        dupDomains: 0,
        dupEmails: 0,
        validRows: 0,
        p0: 0,
        p1: 0,
        p2: 0,
        totalContacts: 0,
        previewRows: [] as Array<{
          row: (typeof parsedBatchRows)[number];
          domain: string;
          isDup: boolean;
          priority: '' | 'P0' | 'P1' | 'P2';
          services: ServiceLine[];
          contactsCount: number;
        }>,
      };
    }

    let dupDomains = 0;
    let dupEmails = 0;
    let validRows = 0;
    let p0 = 0;
    let p1 = 0;
    let p2 = 0;
    let totalContacts = 0;
    const seenDomains = new Set<string>();
    const previewRows: Array<{
      row: (typeof parsedBatchRows)[number];
      domain: string;
      isDup: boolean;
      priority: '' | 'P0' | 'P1' | 'P2';
      services: ServiceLine[];
      contactsCount: number;
    }> = [];

    for (let i = 0; i < parsedBatchRows.length; i++) {
      const r = parsedBatchRows[i];
      if (r.name) validRows++;
      const d = normalizeDomain(r.website);
      const isDup = Boolean(d && (existingDomainMap.has(d) || seenDomains.has(d)));
      if (isDup) dupDomains++;
      if (d) seenDomains.add(d);

      const em = normalizeEmail(r.contact_email);
      if (em && existingEmailSet.has(em)) dupEmails++;

      const prio = normalizePriority(r.priority);
      if (prio === 'P0') p0++;
      if (prio === 'P1') p1++;
      if (prio === 'P2') p2++;

      const splitContacts = parseKeyContactsOrTitles(
        r.key_contacts_or_titles,
        r.contact_name,
        r.contact_role,
        r.contact_email,
        r.contact_linkedin
      );
      totalContacts += splitContacts.length;

      if (previewRows.length < 8) {
        previewRows.push({
          row: r,
          domain: d,
          isDup,
          priority: prio,
          services: inferServiceFitFromBatchRow(r),
          contactsCount: splitContacts.length,
        });
      }
    }

    return { dupDomains, dupEmails, validRows, p0, p1, p2, totalContacts, previewRows };
  }, [parsedBatchRows, existingDomainMap, existingEmailSet]);

  async function handleConfirmCsvImport() {
    if (parsedBatchRows.length === 0) return;
    setImporting(true);
    try {
      const res = await onImportCsv({
        filename: csvFilename || 'aces-pipeline-batch.csv',
        rows: parsedBatchRows,
        duplicateStrategy: dupStrategy,
        assignmentMode: canAssign ? assignmentMode : 'single',
        defaultOwnerId: canAssign ? batchOwnerId : currentUser.id,
        createOpportunities: csvCreateOpps,
        qualifyP0: csvQualifyP0,
      });

      const extras = [
        res.contactsCreatedCount ? `${res.contactsCreatedCount} contacts` : '',
        res.opportunitiesCreatedCount ? `${res.opportunitiesCreatedCount} opportunities` : '',
        res.mergedCount ? `${res.mergedCount} merged` : '',
        res.duplicateCount ? `${res.duplicateCount} duplicates` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      onToast(`Batch imported ${res.createdCount} companies${extras ? ` (${extras})` : ''}.`);
      setShowCsvModal(false);
      setCsvHeaders([]);
      setCsvRows([]);
      setCsvFilename('');
      setIsAcesMaster(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch CSV import failed.', true);
    } finally {
      setImporting(false);
    }
  }

  function handleExportCsv() {
    const headers = [
      'ID',
      'Company',
      'Vertical',
      'Priority',
      'HQ',
      'Recent_Funding',
      'Funding_Date',
      'Key_Contacts_Or_Titles',
      'Website',
      'Annotation_Need',
      'Recommended_Pilot_Offer',
      'Wave',
      'Service_Fit',
      'Owner',
      'Source_URL',
      'Source_Post_Title',
      'Source_Posted_At',
      'Source_Post_Excerpt',
    ];
    const rows = filtered.map((c, idx) => {
      const cContacts = contacts.filter((ct) => ct.company_id === c.id);
      const contactsStr = cContacts
        .map((ct) =>
          ct.role && ct.role.toLowerCase() !== ct.full_name.toLowerCase()
            ? `${ct.full_name} (${ct.role})`
            : ct.full_name
        )
        .join('; ');
      return [
        idx + 1,
        c.name,
        c.industry,
        c.priority || '',
        c.region,
        c.recent_funding || '',
        c.funding_date || '',
        contactsStr,
        c.website || (c.domain ? `https://${c.domain}` : ''),
        c.buying_signal,
        c.proposed_pitch,
        c.outreach_wave || '',
        c.service_fit.join(';'),
        teamMap.get(c.owner_id || '')?.email || '',
        c.source_url || '',
        c.source_post_title || '',
        c.source_posted_at || '',
        c.source_post_excerpt || '',
      ];
    });
    const csv = toCsv(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aces-leads-master-pipeline-${todayIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadSampleCsv() {
    const blob = new Blob([ACES_MASTER_TEMPLATE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aces_intelligence_master_pipeline_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
          marginBottom: 16,
        }}
      >
        <div>
          <p className="kicker">
            <span className="kicker-muted">04 /</span> PROSPECT SOURCING &amp; COMPANIES
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Which companies should we <span className="serif">contact?</span>
          </h2>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowGuide((v) => !v)}
          >
            {showGuide ? 'Hide Guide' : 'Intake Guide'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onGoToHunter}
          >
            <Sparkles size={15} /> AI Auto-Hunt
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setScrapeErr('');
              setScrapedResult(null);
              setScrapeUrl('');
              setScrapePastedText('');
              setDraftSubject('');
              setDraftBody('');
              setShowScrapeModal(true);
            }}
          >
            <Globe size={15} /> Scrape Web / IG / FB
          </button>
          <button
            id="batch-import-csv-btn"
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowCsvModal(true)}
          >
            <Upload size={15} /> Batch Import CSV
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleExportCsv}>
            <Download size={15} /> Export CSV
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              resetManualForm();
              setShowAddModal(true);
            }}
          >
            <Plus size={15} /> Add Company
          </button>
        </div>
      </div>

      {/* Collapsible Guidance Prompt: Adding Companies, People & Pipeline Deals */}
      {showGuide && (
        <div
          className="banner"
          style={{
            marginBottom: 16,
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <div style={{ flex: 1, fontSize: 13 }}>
            <strong style={{ color: 'var(--ink)', display: 'block', marginBottom: 4 }}>
              Quick Guide: Adding Companies, People &amp; Pipeline Opportunities
            </strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 4 }}>
              <div>
                <strong>1. Add Company:</strong> Click <strong>Add Company</strong>,{' '}
                <strong>Batch Import CSV</strong> (12-column master list), or{' '}
                <strong>Scrape Web / IG / FB</strong>. Duplicate domains are flagged automatically.
              </div>
              <div>
                <strong>2. Add People (Decision-Makers):</strong> Enter the primary contact right in
                the Add Company form — or click any company row to open its drawer and add unlimited
                Founders, CTOs, or Heads of Data with email, LinkedIn, or WhatsApp.
              </div>
              <div>
                <strong>3. Put in Pipeline:</strong> Keep <em>&ldquo;Open initial pipeline
                opportunity&rdquo;</em> checked (or add multiple projects per company inside the
                drawer) with an Owner and dated Next Action.
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowGuide(false)}
            title="Dismiss guide"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Workflow Tabs: Company List (Unworked) vs Archived (Active in Pipeline, Outreach, or Partners) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: 14,
        }}
      >
        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${listScope === 'active' ? 'active' : ''}`}
            onClick={() => {
              setListScope('active');
              setSelectedIds([]);
            }}
          >
            Company List ({scopeCounts.active})
          </button>
          <button
            type="button"
            className={`tab-btn ${listScope === 'archived' ? 'active' : ''}`}
            onClick={() => {
              setListScope('archived');
              setSelectedIds([]);
            }}
          >
            <Archive size={12} style={{ marginRight: 5, verticalAlign: '-1px' }} />
            Archived · In Workflow ({scopeCounts.archived})
          </button>
          <button
            type="button"
            className={`tab-btn ${listScope === 'all' ? 'active' : ''}`}
            onClick={() => {
              setListScope('all');
              setSelectedIds([]);
            }}
          >
            All ({scopeCounts.all})
          </button>
        </div>
        <span className="muted" style={{ fontSize: 12 }}>
          Workflow: <strong>Scrape</strong> → <strong>Company List</strong> → <strong>Pipeline</strong> →{' '}
          <strong>Outreach</strong> → <strong>Failed / Partner</strong>. Companies auto-archive once
          moved to Pipeline, Outreach, or Partners.
        </span>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap">
          <Search size={14} />
          <input
            className="input"
            placeholder="Search company, domain, vertical, funding, pilot offer…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="select"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
        >
          <option value="all">All priorities</option>
          <option value="P0">P0 (Top priority)</option>
          <option value="P1">P1 (Standard)</option>
          <option value="P2">P2 (Exploratory)</option>
        </select>

        {distinctWaves.length > 0 && (
          <select
            className="select"
            value={waveFilter}
            onChange={(e) => setWaveFilter(e.target.value)}
          >
            <option value="all">All waves</option>
            {distinctWaves.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        )}

        <select
          className="select"
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
        >
          <option value="all">All ACES service fit</option>
          {SERVICE_LINES.map((sl) => (
            <option key={sl.id} value={sl.id}>
              {sl.label}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
        >
          <option value="all">All owners</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name} ({ROLE_LABELS[m.role]})
            </option>
          ))}
        </select>

        <select
          className="select"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
        >
          <option value="all">All sources</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Always-Visible Bulk Company Actions Bar */}
      {filtered.length > 0 && (
        <div
          className="banner"
          style={{
            marginBottom: 14,
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            background: selectedIds.length > 0 ? 'var(--blue-soft)' : 'var(--paper)',
            borderColor:
              selectedIds.length > 0 ? 'rgba(21, 72, 237, 0.25)' : 'var(--line)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {selectedIds.length > 0 ? (
              <>
                <span className="pill pill-ink mono">{selectedIds.length} selected</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedIds([])}
                >
                  <X size={13} /> Clear
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={selectableCompanies.length === 0}
                  onClick={toggleSelectAll}
                >
                  Select All ({selectableCompanies.length})
                </button>
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  Check companies below to batch {canAssign ? 'assign or delete' : 'delete'}.
                </span>
              </>
            )}
            {!canAssign && (
              <span className="pill" style={{ fontSize: 11 }}>
                Role: {ROLE_LABELS[currentUser.role]} · Can delete own companies (Admin/Manager required to assign or delete others&apos;)
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {canAssign && (
              <>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>
                  Assign to:
                </span>
                <select
                  className="select"
                  style={{ width: 220, padding: '6px 9px', fontSize: 12.5 }}
                  value={bulkOwnerId}
                  onChange={(e) => setBulkOwnerId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {activeTeam.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({ROLE_LABELS[m.role]})
                    </option>
                  ))}
                </select>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--ink-2)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={bulkIncludeOpps}
                    onChange={(e) => setBulkIncludeOpps(e.target.checked)}
                  />
                  Also assign linked opps
                </label>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={bulkBusy || selectedIds.length === 0}
                  onClick={handleBulkAssign}
                >
                  <UserCheck size={13} /> {bulkBusy ? 'Saving…' : 'Assign Selected'}
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!hasGeminiKey || batchScoring || filtered.length === 0}
              onClick={async () => {
                const targetIds = (
                  selectedIds.length > 0 ? selectedIds : filtered.slice(0, 10).map((c) => c.id)
                ).slice(0, 20);
                if (targetIds.length === 0) return;
                setBatchScoreOpen(true);
                setBatchScoring(true);
                setBatchScoreError('');
                setBatchScoreResults([]);
                try {
                  const res = await fetch('/api/ai/score-lead/batch', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ company_ids: targetIds }),
                  });
                  const json = (await res.json().catch(() => ({}))) as {
                    results?: BatchLeadScoreItem[];
                    scored_count?: number;
                    error?: string;
                  };
                  if (!res.ok || !json.results) {
                    throw new Error(json.error || `Batch scoring failed (HTTP ${res.status}).`);
                  }
                  setBatchScoreResults(json.results);
                  onToast(
                    `Batch scored ${json.scored_count ?? json.results.length} leads with gemini-decision-1.`
                  );
                } catch (err) {
                  setBatchScoreError(
                    err instanceof Error ? err.message : 'Batch lead scoring failed.'
                  );
                } finally {
                  setBatchScoring(false);
                }
              }}
              title="Run parallel calibrated scoring via Gemini Decisions API (gemini-decision-1)"
            >
              {batchScoring ? <RefreshCw size={13} className="spin" /> : <Gauge size={13} />}{' '}
              {batchScoring
                ? 'Scoring…'
                : selectedIds.length > 0
                  ? `Tool: Batch Score (${Math.min(selectedIds.length, 20)})`
                  : `Tool: Batch Score Top ${Math.min(filtered.length, 10)}`}
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={bulkBusy || selectedIds.length === 0}
              onClick={handleBulkDelete}
            >
              <Trash2 size={13} />{' '}
              {selectedIds.length > 0
                ? `Delete Selected (${selectedIds.length})`
                : 'Batch Delete'}
            </button>
          </div>
        </div>
      )}

      {batchScoreOpen && (
        <BatchLeadScorePanel
          results={batchScoreResults}
          scoring={batchScoring}
          error={batchScoreError}
          onOpenCompany={onOpenCompany}
          onBulkApply={async (updates) => {
            if (onBulkUpdateCompanies) {
              await onBulkUpdateCompanies(updates);
            }
          }}
          onClose={() => setBatchScoreOpen(false)}
        />
      )}

      {/* Companies Table */}
      <section className="card">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 38 }}>
                  <input
                    type="checkbox"
                    aria-label="Select all deletable companies"
                    disabled={selectableCompanies.length === 0}
                    checked={allFilteredSelected}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th>Company, Priority &amp; Funding</th>
                <th>ACES Fit, Signal &amp; Pilot Offer</th>
                <th>Owner</th>
                <th>Latest Interaction (Coordination)</th>
                <th>Contacts / Opps</th>
                <th>Wave / Source</th>
                <th style={{ width: 64, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--muted)' }}>
                    No companies match your filters. Add manually, batch import a CSV, or scrape a URL.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const owner = c.owner_id ? teamMap.get(c.owner_id) : null;
                  const cContacts = contacts.filter((ct) => ct.company_id === c.id);
                  const cOpps = opportunities.filter((o) => o.company_id === c.id);
                  const latest = latestOutreachByCompany.get(c.id);
                  const latestBy = latest?.logged_by ? teamMap.get(latest.logged_by) : null;
                  const canDeleteRow = canDeleteCompany(c);
                  const isSelected = selectedSet.has(c.id);

                  return (
                    <tr
                      key={c.id}
                      className="clickable"
                      style={isSelected ? { background: 'var(--blue-soft)' } : undefined}
                      onClick={() => onOpenCompany(c.id)}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select company ${c.name}`}
                          disabled={!canDeleteRow}
                          title={
                            canDeleteRow
                              ? `Select ${c.name}`
                              : 'Only the owner, a Manager, or an Admin can delete this company'
                          }
                          checked={isSelected}
                          onChange={() => toggleSelect(c.id)}
                        />
                      </td>
                      <td style={{ minWidth: 210 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {c.priority && (
                            <span
                              className={`pill mono ${
                                c.priority === 'P0'
                                  ? 'pill-danger'
                                  : c.priority === 'P1'
                                    ? 'pill-blue'
                                    : ''
                              }`}
                              style={{ fontSize: 10, padding: '1px 6px' }}
                            >
                              {c.priority}
                            </span>
                          )}
                          <span style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 14 }}>
                            {c.name}
                          </span>
                        </div>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--blue)' }}>
                          {c.domain || '—'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                          {[c.industry, c.region].filter(Boolean).join(' · ') || 'Unspecified'}
                        </div>
                        {c.recent_funding && (
                          <div className="mono" style={{ fontSize: 11, color: 'var(--ok)', fontWeight: 600, marginTop: 3 }}>
                            {c.recent_funding}
                            {c.funding_date ? ` (${c.funding_date})` : ''}
                          </div>
                        )}
                      </td>
                      <td style={{ maxWidth: 360 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 5 }}>
                          <span
                            className={`pill ${
                              c.fit_tier === 'high'
                                ? 'pill-ok'
                                : c.fit_tier === 'medium'
                                  ? 'pill-blue'
                                  : ''
                            }`}
                            style={{ fontSize: 10.5 }}
                          >
                            {c.fit_tier} fit
                          </span>
                          {c.service_fit.map((sf) => (
                            <span key={sf} className="pill" style={{ fontSize: 10.5 }}>
                              {SERVICE_LINE_MAP[sf]?.shortLabel}
                            </span>
                          ))}
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.45 }}>
                          {c.buying_signal || (
                            <span style={{ color: 'var(--muted)' }}>No buying signal logged</span>
                          )}
                        </div>
                        {c.proposed_pitch && (
                          <div style={{ fontSize: 11.5, color: 'var(--blue)', marginTop: 4 }}>
                            <strong>Pilot:</strong> {c.proposed_pitch}
                          </div>
                        )}
                        {(c.source_url || c.source_post_excerpt || c.source_posted_at) && (
                          <div style={{ marginTop: 6 }}>
                            <SourceEvidenceBox
                              sourceUrl={c.source_url}
                              postTitle={c.source_post_title}
                              postExcerpt={c.source_post_excerpt}
                              postedAt={c.source_posted_at}
                              dateFound={c.date_found}
                              compact
                              stopPropagation
                            />
                          </div>
                        )}
                      </td>
                      <td onClick={(e) => canAssign && e.stopPropagation()}>
                        {canAssign ? (
                          <select
                            aria-label={`Assign owner for ${c.name}`}
                            className="select"
                            style={{ padding: '5px 8px', fontSize: 12.5, width: 195 }}
                            value={c.owner_id || ''}
                            onChange={(e) =>
                              onUpdateCompanyOwner(c.id, e.target.value || null)
                            }
                          >
                            <option value="">Unassigned</option>
                            {activeTeam.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.full_name} ({ROLE_LABELS[m.role]})
                              </option>
                            ))}
                          </select>
                        ) : owner ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                            <span className="avatar avatar-sm">
                              {owner.full_name.slice(0, 2).toUpperCase()}
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 600 }}>{owner.full_name}</span>
                          </div>
                        ) : (
                          <span className="pill pill-warn">Unassigned</span>
                        )}
                      </td>
                      <td style={{ minWidth: 200 }}>
                        {latest ? (
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span
                                className={`pill ${latest.replied ? 'pill-ok' : 'pill-blue'}`}
                                style={{ fontSize: 10.5 }}
                              >
                                {CHANNEL_LABEL_MAP[latest.channel]} · {formatRelativeDate(latest.sent_at)}
                              </span>
                              {latest.replied && (
                                <span style={{ fontSize: 11, color: 'var(--ok)', fontWeight: 700 }}>
                                  Replied
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                              By {latestBy?.full_name || 'ACES Team'}: {latest.pitch_summary.slice(0, 68)}
                            </div>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                            Not contacted yet
                          </span>
                        )}
                      </td>
                      <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>
                        <div>{cContacts.length} contacts</div>
                        <div style={{ color: 'var(--blue)' }}>{cOpps.length} opps</div>
                      </td>
                      <td>
                        {c.outreach_wave && (
                          <span className="pill" style={{ fontSize: 10.5, marginBottom: 4 }}>
                            {c.outreach_wave}
                          </span>
                        )}
                        <div style={{ fontSize: 12, fontWeight: 600 }}>{c.source}</div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                          Found {c.date_found}
                        </div>
                        {c.source_posted_at && (
                          <div className="mono" style={{ fontSize: 10.5, color: 'var(--blue)', marginTop: 2 }}>
                            Post: {formatPostedDate(c.source_posted_at)}
                          </div>
                        )}
                      </td>
                      <td
                        style={{ textAlign: 'right', whiteSpace: 'nowrap' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(() => {
                          const wf = workflowByCompany.get(c.id);
                          return (
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              {wf?.archivedFromCompanyList ? (
                                <span
                                  className={`pill ${wf.pillClass}`}
                                  style={{ fontSize: 10.5 }}
                                  title="Automatically archived from Company List because this lead is already in workflow"
                                >
                                  {wf.label}
                                </span>
                              ) : (
                                onMoveToPipeline && (
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    style={{ padding: '4px 8px', minHeight: 28, fontSize: 11.5 }}
                                    disabled={movingPipelineId === c.id || bulkBusy}
                                    title={`Move ${c.name} to Pipeline (archives from Company List)`}
                                    onClick={async () => {
                                      setMovingPipelineId(c.id);
                                      try {
                                        await onMoveToPipeline(c);
                                      } finally {
                                        setMovingPipelineId(null);
                                      }
                                    }}
                                  >
                                    {movingPipelineId === c.id ? (
                                      'Moving…'
                                    ) : (
                                      <>
                                        Pipeline <ArrowRight size={11} />
                                      </>
                                    )}
                                  </button>
                                )
                              )}
                              {canDeleteRow && (
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  style={{ padding: '5px 8px', minHeight: 28 }}
                                  disabled={bulkBusy}
                                  title={`Delete ${c.name}`}
                                  aria-label={`Delete ${c.name}`}
                                  onClick={() => handleSingleDelete(c)}
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ==================== ADD COMPANY MODAL ==================== */}
      {showAddModal && (
        <div className="overlay">
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">PROSPECT INTAKE</p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  Add company &amp; qualification
                </h3>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowAddModal(false)}>
                <X size={17} />
              </button>
            </div>
            <form onSubmit={handleSaveCompany}>
              <div className="modal-body">
                {formErr && <div className="banner banner-danger">{formErr}</div>}

                {liveDupCompany && (
                  <div className="banner banner-danger">
                    <AlertTriangle size={16} />
                    <span>
                      <strong>Duplicate domain flagged:</strong>{' '}
                      <span className="mono">{liveDupCompany.domain}</span> is already tracked under{' '}
                      <strong>{liveDupCompany.name}</strong>.{' '}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ marginLeft: 8 }}
                        onClick={() => {
                          setShowAddModal(false);
                          onOpenCompany(liveDupCompany.id);
                        }}
                      >
                        Open existing record
                      </button>
                    </span>
                  </div>
                )}

                {liveDupEmail && (
                  <div className="banner banner-warn">
                    <AlertTriangle size={16} />
                    <span>
                      <strong>Duplicate contact email flagged:</strong>{' '}
                      <span className="mono">{contactEmail}</span> already exists in Contacts.
                    </span>
                  </div>
                )}

                {/* AI Search Autofill Panel — enter Company Name & Link, click AI Autofill */}
                <div
                  style={{
                    padding: '13px 14px',
                    borderRadius: 12,
                    background: 'var(--blue-tint)',
                    border: '1px solid var(--line-2)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div className="kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <Sparkles size={12} /> AI SEARCH AUTOFILL
                      </div>
                      <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                        Enter the company name and website (or X / IG / FB / LinkedIn link), then
                        click <strong>AI Autofill</strong> to populate the form via live Google
                        Search.
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={
                        autofilling ||
                        !hasGeminiKey ||
                        (!name.trim() &&
                          !website.trim() &&
                          !xUrl.trim() &&
                          !instagramUrl.trim() &&
                          !facebookUrl.trim() &&
                          !sourceUrl.trim())
                      }
                      onClick={handleAutofillCompany}
                      title={
                        hasGeminiKey
                          ? 'Search the web & crawl the link to autofill all company fields'
                          : 'Configure a Gemini API key in Team & Settings to enable AI Autofill'
                      }
                    >
                      <Sparkles size={13} />{' '}
                      {autofilling ? 'Searching & Autofilling…' : 'AI Autofill Form'}
                    </button>
                  </div>

                  <div className="form-grid">
                    <div className="field">
                      <label>Company Name *</label>
                      <input
                        className="input"
                        required
                        placeholder="e.g. Cartesia, Prime Intellect, VoxSEA Labs"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Website / Link (Site, X, IG, FB, LinkedIn, or Post URL)</label>
                      <input
                        className="input"
                        placeholder="https://company.ai or https://x.com/..."
                        value={website}
                        onChange={(e) => setWebsite(e.target.value)}
                      />
                    </div>
                  </div>

                  {!hasGeminiKey && (
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      Add a Gemini API key in <strong>Team &amp; Settings</strong> to enable AI
                      Search Autofill.
                    </div>
                  )}

                  {autofilling && (
                    <AcesLoader
                      variant="compact"
                      title={`AI Search researching ${name.trim() || website.trim()}…`}
                      estimatedMs={6000}
                      steps={[
                        'Crawling link & querying live Google Search…',
                        'Verifying industry, HQ, funding, social links & contacts…',
                        'Matching ACES service lines, buying signal & pilot pitch…',
                      ]}
                    />
                  )}

                  {autofillErr && <div className="banner banner-danger">{autofillErr}</div>}

                  {autofillMeta && !autofilling && (
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: 9,
                        background: '#f3fbf7',
                        border: '1px solid var(--line)',
                        fontSize: 12,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="pill pill-ok" style={{ fontSize: 11 }}>
                          Autofilled {autofillMeta.filledCount} fields ✓
                        </span>
                        {autofillMeta.grounded && (
                          <span className="pill pill-blue" style={{ fontSize: 10.5 }}>
                            Google Search Grounded
                          </span>
                        )}
                        {autofillMeta.liveCrawled && (
                          <span className="pill" style={{ fontSize: 10.5 }}>
                            Link Crawled
                          </span>
                        )}
                        <span className="muted" style={{ fontSize: 11.5 }}>
                          Review the filled fields below and click <strong>Save Company</strong>.
                        </span>
                      </div>
                      {autofillMeta.citations.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span className="muted" style={{ fontSize: 11, fontWeight: 600 }}>
                            Sources:
                          </span>
                          {autofillMeta.citations.slice(0, 4).map((c) => (
                            <a
                              key={c.url}
                              href={c.url}
                              target="_blank"
                              rel="noreferrer"
                              className="pill"
                              style={{ fontSize: 10.5, color: 'var(--blue)' }}
                            >
                              {c.title.slice(0, 34)} ↗
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label>Instagram URL</label>
                    <input
                      className="input"
                      placeholder="https://www.instagram.com/..."
                      value={instagramUrl}
                      onChange={(e) => setInstagramUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Facebook URL</label>
                    <input
                      className="input"
                      placeholder="https://www.facebook.com/..."
                      value={facebookUrl}
                      onChange={(e) => setFacebookUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>X (Twitter) URL</label>
                    <input
                      className="input"
                      placeholder="https://x.com/..."
                      value={xUrl}
                      onChange={(e) => setXUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Vertical / Industry</label>
                    <input
                      className="input"
                      placeholder="e.g. Robotics / Physical AI, Voice AI"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>HQ / Region</label>
                    <input
                      className="input"
                      placeholder="e.g. San Francisco CA, Singapore"
                      value={region}
                      onChange={(e) => setRegion(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Priority</label>
                    <select
                      className="select"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as '' | 'P0' | 'P1' | 'P2')}
                    >
                      <option value="">None</option>
                      <option value="P0">P0 (Top Priority)</option>
                      <option value="P1">P1 (Standard)</option>
                      <option value="P2">P2 (Exploratory)</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>Outreach Wave</label>
                    <input
                      className="input"
                      placeholder="e.g. Week 1 (Dec 2-6)"
                      value={outreachWave}
                      onChange={(e) => setOutreachWave(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Recent Funding</label>
                    <input
                      className="input"
                      placeholder="e.g. $20M Seed"
                      value={recentFunding}
                      onChange={(e) => setRecentFunding(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Funding Date</label>
                    <input
                      className="input"
                      placeholder="e.g. Nov 25 2026"
                      value={fundingDate}
                      onChange={(e) => setFundingDate(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Source</label>
                    <select className="select" value={source} onChange={(e) => setSource(e.target.value)}>
                      {LEAD_SOURCES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Date Found</label>
                    <input
                      type="date"
                      className="input"
                      value={dateFound}
                      onChange={(e) => setDateFound(e.target.value)}
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Exact Source Post / Page URL (Job post, social post, RFP, or website)</label>
                    <input
                      className="input"
                      placeholder="https://company.com/careers/crm-developer or https://facebook.com/.../posts/..."
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Source Post / Page Title</label>
                    <input
                      className="input"
                      placeholder="e.g. Hiring: CRM Developer (HubSpot)"
                      value={sourcePostTitle}
                      onChange={(e) => setSourcePostTitle(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>When Was It Posted?</label>
                    <input
                      className="input"
                      placeholder="YYYY-MM-DD or e.g. Nov 28, 2026"
                      value={sourcePostedAt}
                      onChange={(e) => setSourcePostedAt(e.target.value)}
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Exact Post / Listing Excerpt (for Pipeline Review)</label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 62 }}
                      placeholder="Paste or review the exact post quote showing why this lead fits..."
                      value={sourcePostExcerpt}
                      onChange={(e) => setSourcePostExcerpt(e.target.value)}
                    />
                  </div>

                  <div className="field col-span-2">
                    <label>ACES Service Fit</label>
                    <div className="chip-group">
                      {SERVICE_LINES.map((sl) => (
                        <button
                          key={sl.id}
                          type="button"
                          className={`chip-toggle ${serviceFit.includes(sl.id) ? 'selected' : ''}`}
                          onClick={() => toggleServiceFit(sl.id)}
                        >
                          <span className="mono" style={{ opacity: 0.75 }}>{sl.code}</span>
                          {sl.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <label>Qualification Fit Tier</label>
                    <select
                      className="select"
                      value={fitTier}
                      onChange={(e) => setFitTier(e.target.value as FitTier)}
                    >
                      {FIT_TIERS.map((ft) => (
                        <option key={ft.id} value={ft.id}>
                          {ft.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label>Account Owner</label>
                    <select
                      className="select"
                      disabled={!canAssign}
                      value={ownerId}
                      onChange={(e) => setOwnerId(e.target.value)}
                    >
                      {activeTeam.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.full_name} ({ROLE_LABELS[m.role]})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field col-span-2">
                    <label>Buying Signal / Annotation Need</label>
                    <textarea
                      className="textarea"
                      placeholder="e.g. Multimodal vision + tactile sequence labeling & robot data QA"
                      value={buyingSignal}
                      onChange={(e) => setBuyingSignal(e.target.value)}
                    />
                  </div>

                  <div className="field col-span-2">
                    <label>Recommended Pilot Offer / Proposed Pitch</label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 68 }}
                      placeholder="e.g. 48-hr pilot: 500 vision/tactile clips labeled + IAA report"
                      value={proposedPitch}
                      onChange={(e) => setProposedPitch(e.target.value)}
                    />
                  </div>
                </div>

                {/* Primary Contact */}
                <div style={{ paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                  <p className="kicker" style={{ marginBottom: 10 }}>
                    PRIMARY DECISION-MAKER (OPTIONAL)
                  </p>
                  <div className="form-grid">
                    <div className="field">
                      <label>Contact Full Name</label>
                      <input
                        className="input"
                        placeholder="e.g. Darren Lim"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Role / Title</label>
                      <input
                        className="input"
                        placeholder="e.g. Head of Speech Data"
                        value={contactRole}
                        onChange={(e) => setContactRole(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Work Email</label>
                      <input
                        type="email"
                        className="input"
                        placeholder="darren@company.ai"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>LinkedIn URL</label>
                      <input
                        className="input"
                        placeholder="https://linkedin.com/in/..."
                        value={contactLinkedin}
                        onChange={(e) => setContactLinkedin(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* Auto-create Opportunity */}
                <div
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--paper)',
                    border: '1px solid var(--line)',
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={alsoCreateOpp}
                      onChange={(e) => setAlsoCreateOpp(e.target.checked)}
                    />
                    Also open an initial pipeline opportunity for this company
                  </label>
                  {alsoCreateOpp && (
                    <div className="form-grid" style={{ marginTop: 10 }}>
                      <div className="field">
                        <label>Opportunity Title</label>
                        <input
                          className="input"
                          placeholder="Leave blank for '<Company> — ACES Pilot'"
                          value={oppTitle}
                          onChange={(e) => setOppTitle(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>Est. Value (USD)</label>
                        <input
                          type="number"
                          className="input"
                          value={oppValue}
                          onChange={(e) => setOppValue(e.target.value)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="modal-foot">
                <button type="button" className="btn btn-ghost" onClick={() => setShowAddModal(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving || Boolean(liveDupCompany)}
                >
                  {saving ? 'Saving…' : 'Save Prospect'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== WEB / INSTAGRAM / FACEBOOK AI SCRAPER MODAL ==================== */}
      {showScrapeModal && (
        <div className="overlay">
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">
                  <Sparkles size={13} /> WEB · X (TWITTER) · INSTAGRAM · FACEBOOK SCRAPER + GEMINI AUTO-DRAFT
                </p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  Scrape profile, auto-draft requirements &amp; launch outreach pitch
                </h3>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowScrapeModal(false)}>
                <X size={17} />
              </button>
            </div>
            <div className="modal-body">
              {/* Platform Tabs */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div className="tabs">
                  <button
                    type="button"
                    className={`tab-btn ${scrapePlatform === 'website' ? 'active' : ''}`}
                    onClick={() => {
                      setScrapePlatform('website');
                      setScrapeErr('');
                    }}
                  >
                    Website / RFP
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${scrapePlatform === 'x' ? 'active' : ''}`}
                    onClick={() => {
                      setScrapePlatform('x');
                      setScrapeErr('');
                    }}
                  >
                    X (Twitter)
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${scrapePlatform === 'instagram' ? 'active' : ''}`}
                    onClick={() => {
                      setScrapePlatform('instagram');
                      setScrapeErr('');
                    }}
                  >
                    Instagram
                  </button>
                  <button
                    type="button"
                    className={`tab-btn ${scrapePlatform === 'facebook' ? 'active' : ''}`}
                    onClick={() => {
                      setScrapePlatform('facebook');
                      setScrapeErr('');
                    }}
                  >
                    Facebook
                  </button>
                </div>

                {/* Live Connected Free/API Status Badges */}
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <span className="pill pill-ok" style={{ fontSize: 10.5 }}>
                    X oEmbed Free ✓
                  </span>
                  <span className={`pill ${settings.has_meta_token ? 'pill-ok' : ''}`} style={{ fontSize: 10.5 }}>
                    Meta Free {settings.has_meta_token ? '✓' : '—'}
                  </span>
                  <span className={`pill ${hasGeminiKey ? 'pill-ok' : ''}`} style={{ fontSize: 10.5 }}>
                    Gemini Search {hasGeminiKey ? '✓' : '—'}
                  </span>
                  <span className={`pill ${settings.has_apify_key ? 'pill-ok' : ''}`} style={{ fontSize: 10.5 }}>
                    Apify {settings.has_apify_key ? '✓' : '—'}
                  </span>
                  <span className={`pill ${settings.has_firecrawl_key ? 'pill-ok' : ''}`} style={{ fontSize: 10.5 }}>
                    Firecrawl {settings.has_firecrawl_key ? '✓' : '—'}
                  </span>
                </div>
              </div>

              <form onSubmit={handleRunScrape} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <input
                    className="input"
                    style={{ flex: 1, minWidth: 240 }}
                    placeholder={
                      scrapePlatform === 'x'
                        ? 'https://x.com/handle, https://x.com/handle/status/..., or @handle'
                        : scrapePlatform === 'instagram'
                          ? 'https://instagram.com/company or @handle'
                          : scrapePlatform === 'facebook'
                            ? 'https://facebook.com/pagename or page slug'
                            : 'https://company.ai or vendor RFP / hiring post URL'
                    }
                    value={scrapeUrl}
                    onChange={(e) => {
                      const val = e.target.value;
                      setScrapeUrl(val);
                      if (/(?:^https?:\/\/)?(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\//i.test(val)) {
                        setScrapePlatform('x');
                      } else if (/instagram\.com|instagr\.am/i.test(val)) {
                        setScrapePlatform('instagram');
                      } else if (/facebook\.com|fb\.com|fb\.me/i.test(val)) {
                        setScrapePlatform('facebook');
                      }
                    }}
                  />
                  {scrapePlatform !== 'website' && (
                    <select
                      className="select"
                      style={{ width: 215 }}
                      value={scrapeProvider}
                      onChange={(e) =>
                        setScrapeProvider(e.target.value as SocialScrapeProviderPreference)
                      }
                    >
                      <option value="auto_free_first">Auto (Free First Waterfall)</option>
                      {scrapePlatform !== 'x' && (
                        <option value="meta_graph">Meta Graph API (100% Free)</option>
                      )}
                      <option value="gemini_search">Gemini Search Grounding (Free)</option>
                      <option value="apify">Apify Scraper ($5/mo Free Tier)</option>
                      <option value="firecrawl">Firecrawl (500 Free Credits)</option>
                      <option value="paste_only">Pasted Bio / Post Only (Always Free)</option>
                    </select>
                  )}
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={scraping || (!scrapeUrl.trim() && !scrapePastedText.trim())}
                  >
                    <Globe size={14} />{' '}
                    {scraping
                      ? 'Extracting…'
                      : scrapePlatform === 'x'
                        ? 'Scrape X (Twitter)'
                        : scrapePlatform === 'instagram'
                          ? 'Scrape Instagram'
                          : scrapePlatform === 'facebook'
                            ? 'Scrape Facebook'
                            : 'Scrape Website'}
                  </button>
                </div>

                {/* Always-Free Bio / Post Paste Helper */}
                <div className="field">
                  <label style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {scrapePlatform === 'website'
                      ? 'Optional: Paste page text / RFP snippet if the site blocks automated requests (Always Free)'
                      : scrapePlatform === 'x'
                        ? 'Optional (Always Free): Paste the X post text, founder bio, or thread details for instant extraction without extra APIs'
                        : 'Optional (Always Free): Paste public IG/FB Bio, About section, or post text for instant extraction without extra APIs'}
                  </label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 62 }}
                    placeholder={
                      scrapePlatform === 'website'
                        ? 'Paste RFP / job description / contact snippet…'
                        : scrapePlatform === 'x'
                          ? 'Paste X post / tweet text, founder bio, website link, or hiring thread…'
                          : 'Paste public Instagram bio or Facebook About text (including website, email, WhatsApp/phone, or hiring post)…'
                    }
                    value={scrapePastedText}
                    onChange={(e) => setScrapePastedText(e.target.value)}
                  />
                </div>
              </form>

              {scraping && (
                <div style={{ marginTop: 6 }}>
                  <AcesLoader
                    variant="card"
                    title={`Scraping ${scrapePlatform === 'x' ? 'X (Twitter)' : scrapePlatform === 'instagram' ? 'Instagram' : scrapePlatform === 'facebook' ? 'Facebook' : 'Website'} & auto-drafting with Gemini…`}
                    estimatedMs={8500}
                    steps={[
                      `Extracting ${scrapePlatform === 'website' ? 'website pages & metadata' : `${scrapePlatform === 'x' ? 'X (Twitter)' : scrapePlatform} profile, post, bio & linked website`}…`,
                      'Discovering verified emails, WhatsApp/phones & LinkedIn profiles…',
                      'Gemini auto-drafting scraping requirements & research checklist…',
                      'Drafting tailored pipeline opportunity & outreach pitch…',
                    ]}
                  />
                </div>
              )}

              {scrapeErr && <div className="banner banner-danger">{scrapeErr}</div>}

              {scrapedResult && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {scrapedResult.duplicate_company && (
                    <div className="banner banner-danger">
                      <AlertTriangle size={16} />
                      <span>
                        <strong>Duplicate domain detected:</strong>{' '}
                        <span className="mono">{scrapedResult.duplicate_company.domain}</span> is
                        already tracked as <strong>{scrapedResult.duplicate_company.name}</strong>.
                        You can still launch the auto-drafted pitch below directly against the
                        existing company.
                      </span>
                    </div>
                  )}

                  {/* 1. Complete Company & Social Profile Overview */}
                  <div className="card card-pad" style={{ background: 'var(--paper)' }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        marginBottom: 10,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className="pill pill-ink" style={{ fontSize: 10.5, textTransform: 'uppercase' }}>
                            {scrapedResult.platform}
                          </span>
                          {scrapedResult.priority && (
                            <span
                              className={`pill mono ${
                                scrapedResult.priority === 'P0' ? 'pill-danger' : 'pill-blue'
                              }`}
                              style={{ fontSize: 10.5 }}
                            >
                              {scrapedResult.priority}
                            </span>
                          )}
                          <span
                            className={`pill ${
                              scrapedResult.fit_tier === 'high'
                                ? 'pill-ok'
                                : scrapedResult.fit_tier === 'medium'
                                  ? 'pill-blue'
                                  : ''
                            }`}
                            style={{ fontSize: 10.5 }}
                          >
                            {scrapedResult.fit_tier} fit
                          </span>
                          <strong style={{ fontSize: 16, color: 'var(--ink)' }}>
                            {scrapedResult.company_name}
                          </strong>
                          {scrapedResult.social_profile?.followers_count !== undefined && (
                            <span className="pill mono" style={{ fontSize: 10.5 }}>
                              {scrapedResult.social_profile.followers_count.toLocaleString()} followers
                            </span>
                          )}
                        </div>
                        <div className="mono" style={{ fontSize: 12, color: 'var(--blue)', marginTop: 4 }}>
                          {scrapedResult.domain || scrapedResult.url} ·{' '}
                          {scrapedResult.industry || 'Industry TBD'} ·{' '}
                          {scrapedResult.region || 'Global'}
                          {scrapedResult.company_size && scrapedResult.company_size !== 'Unknown'
                            ? ` · Size: ${scrapedResult.company_size}`
                            : ''}
                        </div>
                        {(scrapedResult.recent_funding || scrapedResult.social_profile?.category) && (
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4, fontSize: 12 }}>
                            {scrapedResult.recent_funding && (
                              <span className="mono" style={{ color: 'var(--ok)', fontWeight: 700 }}>
                                Funding: {scrapedResult.recent_funding}
                                {scrapedResult.funding_date ? ` (${scrapedResult.funding_date})` : ''}
                              </span>
                            )}
                            {scrapedResult.social_profile?.category && (
                              <span style={{ color: 'var(--muted)' }}>
                                Category: {scrapedResult.social_profile.category}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                        {scrapedResult.providers_used.map((prov) => (
                          <span key={prov} className="pill pill-ok" style={{ fontSize: 10.5 }}>
                            {prov}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Links strip */}
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, fontSize: 11.5 }}>
                      {scrapedResult.external_website && (
                        <span className="pill mono">Web: {scrapedResult.external_website}</span>
                      )}
                      {scrapedResult.instagram_url && (
                        <span className="pill mono">IG: {scrapedResult.instagram_url}</span>
                      )}
                      {scrapedResult.facebook_url && (
                        <span className="pill mono">FB: {scrapedResult.facebook_url}</span>
                      )}
                      {scrapedResult.x_url && (
                        <span className="pill mono">X: {scrapedResult.x_url}</span>
                      )}
                    </div>

                    {scrapedResult.social_profile?.bio && (
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: '#fff',
                          border: '1px solid var(--line)',
                          fontSize: 12.5,
                          color: 'var(--ink-2)',
                          marginBottom: 10,
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        <strong style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)' }}>
                          Bio / About:
                        </strong>{' '}
                        {scrapedResult.social_profile.bio}
                      </div>
                    )}

                    {/* Exact Scraped Source Post / Page Evidence */}
                    <div style={{ marginBottom: 10 }}>
                      <SourceEvidenceBox
                        sourceUrl={scrapedResult.source_url || scrapedResult.url}
                        postTitle={scrapedResult.source_post_title}
                        postExcerpt={scrapedResult.source_post_excerpt}
                        postedAt={scrapedResult.source_posted_at}
                      />
                    </div>

                    {scrapedResult.social_profile?.recent_post_items &&
                    scrapedResult.social_profile.recent_post_items.length > 0 ? (
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: '#fff',
                          border: '1px solid var(--line)',
                          fontSize: 12,
                          color: 'var(--ink-2)',
                          marginBottom: 10,
                        }}
                      >
                        <strong style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)', display: 'block', marginBottom: 5 }}>
                          Scraped Posts &amp; Timestamps ({scrapedResult.social_profile.recent_post_items.length}):
                        </strong>
                        <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {scrapedResult.social_profile.recent_post_items.slice(0, 5).map((item, i) => (
                            <li key={i}>
                              <div>{item.text.slice(0, 200)}</div>
                              <div className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                                {item.posted_at && (
                                  <span>Posted {formatPostedDate(item.posted_at)}</span>
                                )}
                                {item.url && (
                                  <a href={item.url} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)' }}>
                                    Open Post ↗
                                  </a>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : scrapedResult.social_profile?.recent_posts &&
                      scrapedResult.social_profile.recent_posts.length > 0 ? (
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 8,
                          background: '#fff',
                          border: '1px solid var(--line)',
                          fontSize: 12,
                          color: 'var(--ink-2)',
                          marginBottom: 10,
                        }}
                      >
                        <strong style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                          Recent Public Posts / Captions ({scrapedResult.social_profile.recent_posts.length}):
                        </strong>
                        <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 3 }}>
                          {scrapedResult.social_profile.recent_posts.slice(0, 4).map((post, i) => (
                            <li key={i}>{post.slice(0, 180)}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    <div style={{ fontSize: 13, marginBottom: 6 }}>
                      <strong>Buying Signal:</strong> {scrapedResult.buying_signal}
                    </div>
                    {scrapedResult.proposed_pitch && (
                      <div style={{ fontSize: 13, marginBottom: 8 }}>
                        <strong>Recommended Pilot Offer:</strong> {scrapedResult.proposed_pitch}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                      {scrapedResult.service_fit.map((sf) => (
                        <span key={sf} className="pill pill-blue">
                          {SERVICE_LINE_MAP[sf]?.label}
                        </span>
                      ))}
                    </div>

                    {/* Auto-Drafted Pipeline Opportunity Spec */}
                    <div
                      style={{
                        padding: '9px 11px',
                        borderRadius: 8,
                        background: '#fff',
                        border: '1px solid var(--line)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                        fontSize: 12.5,
                      }}
                    >
                      <div>
                        <div className="kpi-label" style={{ marginBottom: 2 }}>
                          Auto-Drafted Pipeline Opportunity
                        </div>
                        <strong>{scrapedResult.recommended_opp_title}</strong>
                        <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 2 }}>
                          Next Action: {scrapedResult.recommended_next_action}
                        </div>
                      </div>
                      <div className="mono" style={{ fontWeight: 700, color: 'var(--blue)', fontSize: 14 }}>
                        {formatCurrency(scrapedResult.recommended_opp_value)}
                      </div>
                    </div>
                  </div>

                  {/* 2. Gemini Auto-Drafted Scraping Requirements & Research Checklist */}
                  <div className="card card-pad" style={{ background: '#fff' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                      <strong style={{ fontSize: 13.5, color: 'var(--ink)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Sparkles size={14} style={{ color: 'var(--blue)' }} />
                        {scrapedResult.used_gemini
                          ? 'Gemini Auto-Drafted Scraping Requirements & Research Brief'
                          : 'Auto-Drafted Scraping Requirements & Research Brief'}
                      </strong>
                      <span className="pill pill-blue" style={{ fontSize: 10.5 }}>
                        {scrapedResult.pages_fetched.length} source{scrapedResult.pages_fetched.length === 1 ? '' : 's'} analyzed
                      </span>
                    </div>

                    <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginBottom: 10 }}>
                      <strong>ACES Scope / Data Requirements:</strong>{' '}
                      {scrapedResult.scraping_requirements.data_needs_summary}
                    </div>

                    <div className="split-2">
                      <div>
                        <div className="kpi-label">Target Decision-Maker Roles to Scrape</div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 10 }}>
                          {scrapedResult.scraping_requirements.target_roles.map((role) => (
                            <span key={role} className="pill" style={{ fontSize: 11 }}>
                              {role}
                            </span>
                          ))}
                        </div>

                        <div className="kpi-label">Missing Lead Fields to Verify</div>
                        {scrapedResult.scraping_requirements.missing_fields.length === 0 ? (
                          <div style={{ fontSize: 12, color: 'var(--ok)', fontWeight: 600 }}>
                            All core fields extracted!
                          </div>
                        ) : (
                          <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: 'var(--warn)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                            {scrapedResult.scraping_requirements.missing_fields.map((mf, i) => (
                              <li key={i}>{mf}</li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div>
                        <div className="kpi-label">Recommended Follow-Up Scraping / Verification Steps</div>
                        <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: 'var(--ink-2)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {scrapedResult.scraping_requirements.follow_up_research.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* 3. All Extracted Contacts, Emails, Phones/WhatsApp & LinkedIn */}
                  <div className="card card-pad" style={{ background: 'var(--paper)' }}>
                    <div className="kpi-label" style={{ marginBottom: 8 }}>
                      Extracted People ({scrapedResult.contacts.length}) · Emails ({scrapedResult.emails.length}) · Phones/WhatsApp ({scrapedResult.phones.length}) · LinkedIn ({scrapedResult.linkedin_urls.length})
                    </div>
                    {scrapedResult.contacts.length > 0 && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8, marginBottom: 10 }}>
                        {scrapedResult.contacts.map((ct, idx) => (
                          <div
                            key={`${ct.email || ct.full_name}-${idx}`}
                            style={{
                              padding: '8px 10px',
                              borderRadius: 8,
                              background: '#fff',
                              border: '1px solid var(--line)',
                              fontSize: 12,
                            }}
                          >
                            <div style={{ fontWeight: 700, color: 'var(--ink)' }}>{ct.full_name}</div>
                            {ct.role && <div style={{ color: 'var(--muted)', fontSize: 11.5 }}>{ct.role}</div>}
                            {ct.email && (
                              <div className="mono" style={{ fontSize: 11.5, color: 'var(--blue)', marginTop: 2 }}>
                                {ct.email}{' '}
                                {scrapedResult.duplicate_contact_emails.includes(ct.email) && (
                                  <span className="pill pill-warn" style={{ fontSize: 9.5 }}>
                                    Exists
                                  </span>
                                )}
                              </div>
                            )}
                            {ct.whatsapp && (
                              <div className="mono" style={{ fontSize: 11.5, color: 'var(--ok)' }}>
                                WA/Tel: {ct.whatsapp}
                              </div>
                            )}
                            {ct.linkedin_url && (
                              <div className="mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {ct.linkedin_url}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="split-2">
                      <div>
                        <div className="kpi-label">All Raw Emails &amp; Phones</div>
                        {scrapedResult.emails.length === 0 && scrapedResult.phones.length === 0 ? (
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                            No public emails or phone numbers found.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            {scrapedResult.emails.map((em) => (
                              <span key={em} className="mono" style={{ fontSize: 12 }}>
                                {em}{' '}
                                {scrapedResult.duplicate_contact_emails.includes(em) && (
                                  <span className="pill pill-warn" style={{ fontSize: 10 }}>
                                    Exists
                                  </span>
                                )}
                              </span>
                            ))}
                            {scrapedResult.phones.map((ph) => (
                              <span key={ph} className="mono" style={{ fontSize: 12, color: 'var(--ok)' }}>
                                {ph}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="kpi-label">Discovered LinkedIn &amp; Provider Notes</div>
                        {scrapedResult.linkedin_urls.length === 0 ? (
                          <div style={{ fontSize: 12, color: 'var(--muted)' }}>No LinkedIn URLs found.</div>
                        ) : (
                          scrapedResult.linkedin_urls.slice(0, 4).map((li) => (
                            <div
                              key={li}
                              className="mono"
                              style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis' }}
                            >
                              {li}
                            </div>
                          ))
                        )}
                        {scrapedResult.provider_notes.length > 0 && (
                          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
                            Notes: {scrapedResult.provider_notes.join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 4. Connected Workflow: Gemini Auto-Drafted Outreach Pitch (Editable) */}
                  <div
                    className="card card-pad"
                    style={{
                      background: 'var(--blue-soft)',
                      borderColor: 'rgba(21, 72, 237, 0.25)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 8,
                        marginBottom: 10,
                      }}
                    >
                      <strong style={{ fontSize: 13.5, color: 'var(--ink)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Send size={14} style={{ color: 'var(--blue)' }} />
                        Connected Outreach Draft (Auto-Generated from Scrape)
                      </strong>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <select
                          aria-label="Draft outreach channel"
                          className="select"
                          style={{ padding: '4px 8px', fontSize: 12, width: 'auto' }}
                          value={draftChannel}
                          onChange={(e) => setDraftChannel(e.target.value as OutreachChannel)}
                        >
                          {OUTREACH_CHANNELS.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              {ch.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={handleCopyScrapeDraft}
                        >
                          <Copy size={12} /> Copy Draft
                        </button>
                      </div>
                    </div>

                    <div className="field" style={{ marginBottom: 8 }}>
                      <label style={{ fontSize: 11.5 }}>Subject / Opener</label>
                      <input
                        className="input"
                        value={draftSubject}
                        onChange={(e) => setDraftSubject(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label style={{ fontSize: 11.5 }}>Message Body (passed directly into Outreach Composer)</label>
                      <textarea
                        className="textarea"
                        style={{ minHeight: 110, background: '#fff' }}
                        value={draftBody}
                        onChange={(e) => setDraftBody(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-foot" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={() => setShowScrapeModal(false)}>
                Close
              </button>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {!scrapedResult && (scrapeUrl.trim() || scrapePastedText.trim()) && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={transferManualScrapeFallback}
                  >
                    Save Manually Without API →
                  </button>
                )}
                {scrapedResult && !scrapedResult.duplicate_company && (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={savingScraped}
                      onClick={transferScrapedToForm}
                    >
                      Review &amp; Edit in Form →
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={savingScraped}
                      onClick={handleSaveScrapedAndOpenPitch}
                    >
                      <Send size={14} />{' '}
                      {savingScraped
                        ? 'Saving Lead & Opening Pitch…'
                        : 'Save Lead & Open Outreach Pitch →'}
                    </button>
                  </>
                )}
                {scrapedResult?.duplicate_company && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      const existingId = scrapedResult.duplicate_company?.id;
                      setShowScrapeModal(false);
                      onOpenComposer(existingId, undefined, {
                        channel: draftChannel,
                        subject: draftSubject,
                        body: draftBody,
                        pitchSummary: scrapedResult.draft_outreach.pitch_summary,
                        serviceLine: scrapedResult.service_fit[0] || 'annotation_data',
                      });
                    }}
                  >
                    <Send size={14} /> Open Existing Company &amp; Draft Pitch →
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== BATCH CSV IMPORT MODAL ==================== */}
      {showCsvModal && (
        <div className="overlay">
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">
                  <FileSpreadsheet size={13} /> BATCH CSV IMPORT → SUPABASE
                </p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  Import ACES Master Pipeline CSV (up to 1,000 rows)
                </h3>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCsvModal(false)}>
                <X size={17} />
              </button>
            </div>
            <div className="modal-body">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleCsvDrop}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 14,
                  flexWrap: 'wrap',
                  padding: 18,
                  borderRadius: 12,
                  border: `1.5px dashed ${dragActive ? 'var(--blue)' : 'var(--line-2)'}`,
                  background: dragActive ? 'var(--blue-tint)' : 'var(--paper)',
                  transition: 'all 0.16s',
                }}
              >
                <div>
                  <strong style={{ display: 'block', marginBottom: 4, color: 'var(--ink)' }}>
                    Drop your ACES Master Pipeline CSV here or choose file
                  </strong>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8 }}>
                    Columns: ID, Company, Vertical, Priority, HQ, Recent_Funding, Funding_Date,
                    Key_Contacts_Or_Titles, Website, Annotation_Need, Recommended_Pilot_Offer, Wave
                  </div>
                  <input type="file" accept=".csv,text/csv" onChange={handleCsvFileChange} />
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={downloadSampleCsv}>
                  <Download size={13} /> Download ACES CSV Template
                </button>
              </div>

              {csvHeaders.length > 0 && (
                <>
                  <div className={`banner ${isAcesMaster ? 'banner-ok' : ''}`}>
                    <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <span>
                          <strong>{csvFilename}</strong> · {csvRows.length} rows parsed
                          {isAcesMaster && ' · ACES Master Pipeline format auto-detected'}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                          onClick={() => setShowColumnMapper((v) => !v)}
                        >
                          {showColumnMapper ? 'Hide Column Mapper' : 'Edit Column Mapping'}
                        </button>
                      </div>
                      <div style={{ fontSize: 12.5, marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <span>
                          <strong>{csvPreviewStats.validRows}</strong> companies
                        </span>
                        <span>
                          <strong>{csvPreviewStats.totalContacts}</strong> split contacts/titles
                        </span>
                        <span>
                          Priorities: <strong className="mono">P0:{csvPreviewStats.p0}</strong> ·{' '}
                          <strong className="mono">P1:{csvPreviewStats.p1}</strong> ·{' '}
                          <strong className="mono">P2:{csvPreviewStats.p2}</strong>
                        </span>
                        <span style={{ color: csvPreviewStats.dupDomains > 0 ? 'var(--warn)' : 'var(--ok)' }}>
                          <strong>{csvPreviewStats.dupDomains}</strong> duplicate domains
                        </span>
                      </div>
                    </div>
                  </div>

                  {showColumnMapper && (
                    <div className="card card-pad" style={{ background: 'var(--paper)' }}>
                      <p className="kicker" style={{ marginBottom: 10 }}>
                        COLUMN MAPPING
                      </p>
                      <div className="form-grid-3">
                        {(
                          [
                            ['name', 'Company *'],
                            ['industry', 'Vertical / Industry'],
                            ['priority', 'Priority (P0/P1/P2)'],
                            ['region', 'HQ / Region'],
                            ['recent_funding', 'Recent Funding'],
                            ['funding_date', 'Funding Date'],
                            ['key_contacts_or_titles', 'Key Contacts / Titles (;)'],
                            ['website', 'Website / Domain'],
                            ['buying_signal', 'Annotation Need / Signal'],
                            ['proposed_pitch', 'Recommended Pilot Offer'],
                            ['outreach_wave', 'Wave'],
                            ['contact_email', 'Contact Email (optional)'],
                          ] as const
                        ).map(([fieldKey, label]) => (
                          <div key={fieldKey} className="field">
                            <label>{label}</label>
                            <select
                              className="select"
                              value={colMap[fieldKey] ?? -1}
                              onChange={(e) =>
                                setColMap((prev) => ({ ...prev, [fieldKey]: Number(e.target.value) }))
                              }
                            >
                              <option value={-1}>— Ignore —</option>
                              {csvHeaders.map((h, idx) => (
                                <option key={`${h}-${idx}`} value={idx}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Live Preview of First 8 Parsed Rows */}
                  <div className="card">
                    <div className="card-head" style={{ padding: '10px 14px' }}>
                      <strong style={{ fontSize: 13 }}>
                        Batch Preview (first {csvPreviewStats.previewRows.length} of {csvRows.length} rows)
                      </strong>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                        Auto-splits &ldquo;;&rdquo; contacts &amp; infers ACES service fit
                      </span>
                    </div>
                    <div className="table-wrap">
                      <table className="data-table" style={{ fontSize: 12 }}>
                        <thead>
                          <tr>
                            <th>Company &amp; Domain</th>
                            <th>Priority / Wave</th>
                            <th>Funding</th>
                            <th>Contacts</th>
                            <th>Auto Service Fit</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {csvPreviewStats.previewRows.map((item, idx) => (
                            <tr key={`${item.row.name}-${idx}`}>
                              <td>
                                <strong>{item.row.name || '—'}</strong>
                                <div className="mono" style={{ fontSize: 11, color: 'var(--blue)' }}>
                                  {item.domain || 'no website'}
                                </div>
                              </td>
                              <td>
                                {item.priority && (
                                  <span
                                    className={`pill mono ${item.priority === 'P0' ? 'pill-danger' : 'pill-blue'}`}
                                    style={{ fontSize: 10, marginRight: 4 }}
                                  >
                                    {item.priority}
                                  </span>
                                )}
                                <span style={{ fontSize: 11.5 }}>{item.row.outreach_wave || '—'}</span>
                              </td>
                              <td style={{ fontSize: 11.5 }}>{item.row.recent_funding || '—'}</td>
                              <td className="mono">{item.contactsCount}</td>
                              <td>
                                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                  {item.services.map((s) => (
                                    <span key={s} className="pill" style={{ fontSize: 10 }}>
                                      {SERVICE_LINE_MAP[s]?.shortLabel}
                                    </span>
                                  ))}
                                </div>
                              </td>
                              <td>
                                {item.isDup ? (
                                  <span className="pill pill-warn" style={{ fontSize: 10 }}>
                                    Duplicate
                                  </span>
                                ) : (
                                  <span className="pill pill-ok" style={{ fontSize: 10 }}>
                                    Ready
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Batch Import Settings */}
                  <div className="form-grid-3">
                    <div className="field">
                      <label>Duplicate Domain Handling</label>
                      <select
                        className="select"
                        value={dupStrategy}
                        onChange={(e) => setDupStrategy(e.target.value as 'skip' | 'merge')}
                      >
                        <option value="skip">Skip duplicates (recommended)</option>
                        <option value="merge">Merge fields &amp; contacts into existing</option>
                      </select>
                    </div>

                    <div className="field">
                      <label>Owner Assignment</label>
                      <select
                        className="select"
                        disabled={!canAssign}
                        value={assignmentMode}
                        onChange={(e) =>
                          setAssignmentMode(e.target.value as 'single' | 'round_robin')
                        }
                      >
                        <option value="single">Assign all to single owner</option>
                        <option value="round_robin">Round-robin across active team</option>
                      </select>
                    </div>

                    <div className="field">
                      <label>Default Owner</label>
                      <select
                        className="select"
                        disabled={!canAssign || assignmentMode === 'round_robin'}
                        value={batchOwnerId}
                        onChange={(e) => setBatchOwnerId(e.target.value)}
                      >
                        {activeTeam.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name} ({ROLE_LABELS[m.role]})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--paper)',
                      border: '1px solid var(--line)',
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={csvCreateOpps}
                        onChange={(e) => setCsvCreateOpps(e.target.checked)}
                      />
                      Auto-create pipeline opportunities with Wave-staggered due dates &amp; Pilot Offer as next action
                    </label>
                    {csvCreateOpps && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--muted)' }}>
                        <input
                          type="checkbox"
                          checked={csvQualifyP0}
                          onChange={(e) => setCsvQualifyP0(e.target.checked)}
                        />
                        Place P0 opportunities directly into &ldquo;Qualified&rdquo; stage (P1/P2 start in &ldquo;New&rdquo;)
                      </label>
                    )}
                  </div>
                  {importing && (
                    <div style={{ marginTop: 10 }}>
                      <AcesLoader
                        variant="compact"
                        title={`Batch importing ${csvRows.length} companies into ACES Leads…`}
                        estimatedMs={4500}
                        steps={[
                          'Deduplicating domains & contacts…',
                          'Splitting key contacts & inferring ACES service fit…',
                          'Creating companies & staggered pipeline opportunities…',
                        ]}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="modal-foot">
              <button type="button" className="btn btn-ghost" onClick={() => setShowCsvModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={importing || csvRows.length === 0}
                onClick={handleConfirmCsvImport}
              >
                <Upload size={14} />{' '}
                {importing ? 'Importing Batch…' : `Batch Import ${csvRows.length} Companies`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
