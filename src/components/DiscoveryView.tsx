'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Plus,
  Radar,
  Send,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import SourceEvidenceBox from './SourceEvidenceBox';
import { postScrapeJson } from '@/lib/scrape-client';
import {
  formatCurrency,
  formatRelativeDate,
  ROLE_LABELS,
  SERVICE_LINE_MAP,
  SERVICE_LINES,
} from '@/lib/constants';
import type {
  AutoHuntChannel,
  AutoHuntedLead,
  AutoHuntResponse,
  DiscoveryAlert,
  DiscoveryMatch,
  OutreachChannel,
  ServiceLine,
  TeamMember,
  TemplateServiceLine,
} from '@/lib/types';

interface DiscoveryViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  alerts: DiscoveryAlert[];
  matches: DiscoveryMatch[];
  hasGeminiKey: boolean;
  onDiscoveryAction: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onRefreshWorkspace: () => Promise<void>;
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
  onToast: (msg: string, isError?: boolean) => void;
}

const EXAMPLE_PROMPTS = [
  'AI labs partnerships',
  'Robotics & egocentric video data annotation startups',
  'Healthcare & clinical AI evaluation teams',
  'Voice, Tagalog & Southeast Asia multilingual speech AI companies',
  'B2B SaaS & digital agencies needing custom AI agents',
];

const CHANNEL_META: Array<{ id: AutoHuntChannel; label: string; sub: string }> = [
  { id: 'google', label: 'Google Search', sub: 'Websites, RFPs & partnerships' },
  { id: 'x', label: 'X (Twitter)', sub: 'Founder posts, launches & vendor calls' },
  { id: 'facebook', label: 'Facebook', sub: 'Public business pages' },
  { id: 'instagram', label: 'Instagram', sub: 'Business & creator accounts' },
];

export default function DiscoveryView({
  currentUser,
  team,
  alerts,
  matches,
  hasGeminiKey,
  onDiscoveryAction,
  onRefreshWorkspace,
  onOpenComposer,
  onToast,
}: DiscoveryViewProps) {
  // ---- AI Prompt-to-Pipeline Auto-Scraper state ----
  const [huntPrompt, setHuntPrompt] = useState('AI labs partnerships');
  const [huntChannels, setHuntChannels] = useState<AutoHuntChannel[]>([
    'google',
    'x',
    'facebook',
    'instagram',
  ]);
  const [huntServiceLine, setHuntServiceLine] = useState<ServiceLine | 'auto'>('auto');
  const [huntRegion, setHuntRegion] = useState('Global');
  const [huntCount, setHuntCount] = useState(6);
  const [deepScrapeWebsites, setDeepScrapeWebsites] = useState(true);
  const [autoSaveMode, setAutoSaveMode] = useState<'review_first' | 'auto_add_pipeline'>(
    'review_first'
  );
  const [huntOwnerId, setHuntOwnerId] = useState(currentUser.id);
  const [hunting, setHunting] = useState(false);
  const [huntErr, setHuntErr] = useState('');
  const [huntUnconfirmedSave, setHuntUnconfirmedSave] = useState(false);
  const [huntResult, setHuntResult] = useState<AutoHuntResponse | null>(null);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [savedLeadIds, setSavedLeadIds] = useState<string[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);
  const [savingSingleId, setSavingSingleId] = useState<string | null>(null);
  const [expandedDraftId, setExpandedDraftId] = useState<string | null>(null);

  // ---- Saved Discovery Alerts & Queue state ----
  const [name, setName] = useState('');
  const [keywords, setKeywords] = useState('');
  const [serviceLine, setServiceLine] = useState<ServiceLine>('annotation_data');
  const [tab, setTab] = useState<'pending' | 'qualified' | 'dismissed'>('pending');
  const [runningAlertId, setRunningAlertId] = useState<string | null>(null);
  const [assignOwnerMap, setAssignOwnerMap] = useState<Record<string, string>>({});
  const [showManualMatch, setShowManualMatch] = useState(false);

  // Manual signal match form
  const [mCompany, setMCompany] = useState('');
  const [mWebsite, setMWebsite] = useState('');
  const [mSourceUrl, setMSourceUrl] = useState('');
  const [mSignal, setMSignal] = useState('');
  const [mService, setMService] = useState<ServiceLine>('annotation_data');

  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const activeTeam = useMemo(() => team.filter((m) => m.active), [team]);

  const visibleMatches = useMemo(
    () => matches.filter((m) => m.status === tab),
    [matches, tab]
  );

  const savedLeadSet = useMemo(() => new Set(savedLeadIds), [savedLeadIds]);
  const selectedLeadSet = useMemo(() => new Set(selectedLeadIds), [selectedLeadIds]);

  const addableHuntedLeads = useMemo(
    () =>
      (huntResult?.leads || []).filter(
        (l) => !l.is_duplicate && !savedLeadSet.has(l.id)
      ),
    [huntResult, savedLeadSet]
  );

  function toggleChannel(ch: AutoHuntChannel) {
    setHuntChannels((prev) => {
      if (prev.includes(ch)) {
        if (prev.length === 1) return prev; // Keep at least 1 channel active
        return prev.filter((x) => x !== ch);
      }
      return [...prev, ch];
    });
  }

  function toggleLeadSelection(id: string) {
    setSelectedLeadIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAllLeads() {
    if (
      addableHuntedLeads.length > 0 &&
      addableHuntedLeads.every((l) => selectedLeadSet.has(l.id))
    ) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(addableHuntedLeads.map((l) => l.id));
    }
  }

  async function handleRunAutoHunt(e: React.FormEvent) {
    e.preventDefault();
    if (!huntPrompt.trim()) return;
    setHuntErr('');
    setHuntUnconfirmedSave(false);
    setHunting(true);
    setHuntResult(null);
    setSelectedLeadIds([]);
    setSavedLeadIds([]);

    try {
      const result = await postScrapeJson<AutoHuntResponse>(
        '/api/ai/auto-hunt',
        {
          prompt: huntPrompt.trim(),
          channels: huntChannels,
          service_line: huntServiceLine,
          region: huntRegion.trim() || 'Global',
          target_count: huntCount,
          deep_scrape_websites: deepScrapeWebsites,
          auto_save_mode: autoSaveMode,
          assign_owner_id: canAssign ? huntOwnerId : currentUser.id,
        },
        { autoSaveRequested: autoSaveMode === 'auto_add_pipeline' }
      );

      if (!result.ok) {
        setHuntErr(result.error);
        setHuntUnconfirmedSave(result.unconfirmedSave);
        return;
      }

      const json = result.data;
      setHuntResult(json);

      if (json.auto_saved) {
        setSavedLeadIds(json.leads.filter((l) => !l.is_duplicate).map((l) => l.id));
        await onRefreshWorkspace();
        onToast(
          `Confirmed saved: ${json.auto_saved.companiesCreated} companies, ${json.auto_saved.contactsCreated} contacts & ${json.auto_saved.opportunitiesCreated} pipeline opportunities.`
        );
      } else {
        const freshIds = json.leads.filter((l) => !l.is_duplicate).map((l) => l.id);
        setSelectedLeadIds(freshIds);
        onToast(
          json.partial
            ? `Returned ${json.leads.length} partial results (one or more channels stalled — see warning above).`
            : `Found ${json.leads.length} matching businesses across ${huntChannels.join(', ')}.`
        );
      }
    } finally {
      setHunting(false);
    }
  }

  async function handleSaveSelectedHuntedLeads() {
    if (!huntResult || selectedLeadIds.length === 0) return;
    const chosen = huntResult.leads.filter(
      (l) => selectedLeadSet.has(l.id) && !l.is_duplicate && !savedLeadSet.has(l.id)
    );
    if (chosen.length === 0) return;

    setSavingBatch(true);
    try {
      const res = await fetch('/api/ai/auto-hunt/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leads: chosen,
          owner_id: canAssign ? huntOwnerId : currentUser.id,
          prompt_summary: huntPrompt.trim(),
        }),
      });
      const json = (await res.json()) as {
        companiesCreated?: number;
        contactsCreated?: number;
        opportunitiesCreated?: number;
        skippedDuplicates?: number;
        error?: string;
      };
      if (!res.ok) {
        onToast(json.error || 'Failed to add selected companies.', true);
        return;
      }
      setSavedLeadIds((prev) => Array.from(new Set([...prev, ...chosen.map((c) => c.id)])));
      setSelectedLeadIds([]);
      await onRefreshWorkspace();
      onToast(
        `Added ${json.companiesCreated || 0} companies, ${json.contactsCreated || 0} contacts & ${json.opportunitiesCreated || 0} pipeline opportunities.`
      );
    } catch {
      onToast('Network error while saving auto-hunted leads.', true);
    } finally {
      setSavingBatch(false);
    }
  }

  async function handleSaveLeadAndPitch(lead: AutoHuntedLead) {
    if (lead.is_duplicate && lead.duplicate_company) {
      onOpenComposer(lead.duplicate_company.id, undefined, {
        channel: lead.draft_outreach.channel,
        subject: lead.draft_outreach.subject,
        body: lead.draft_outreach.body,
        pitchSummary: lead.draft_outreach.pitch_summary,
        serviceLine: lead.service_fit[0] || 'annotation_data',
      });
      return;
    }

    setSavingSingleId(lead.id);
    try {
      const res = await fetch('/api/ai/auto-hunt/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leads: [lead],
          owner_id: canAssign ? huntOwnerId : currentUser.id,
          prompt_summary: huntPrompt.trim(),
        }),
      });
      const json = (await res.json()) as {
        savedItems?: Array<{
          leadId: string;
          company: { id: string };
          opportunity: { id: string } | null;
        }>;
        error?: string;
      };
      if (!res.ok) {
        onToast(json.error || 'Failed to save lead.', true);
        return;
      }
      setSavedLeadIds((prev) => Array.from(new Set([...prev, lead.id])));
      setSelectedLeadIds((prev) => prev.filter((id) => id !== lead.id));
      await onRefreshWorkspace();
      const first = json.savedItems?.[0];
      if (first) {
        onToast(`Saved "${lead.company_name}" to Companies & Pipeline.`);
        onOpenComposer(first.company.id, first.opportunity?.id, {
          channel: lead.draft_outreach.channel,
          subject: lead.draft_outreach.subject,
          body: lead.draft_outreach.body,
          pitchSummary: lead.draft_outreach.pitch_summary,
          serviceLine: lead.service_fit[0] || 'annotation_data',
        });
      }
    } catch {
      onToast('Network error while saving lead.', true);
    } finally {
      setSavingSingleId(null);
    }
  }

  async function handleSavePromptAsAlert() {
    if (!huntPrompt.trim()) return;
    const alertName =
      huntPrompt.trim().length > 48
        ? `${huntPrompt.trim().slice(0, 48)}…`
        : huntPrompt.trim();
    await onDiscoveryAction({
      action: 'create_alert',
      name: alertName,
      query_keywords: `${huntPrompt.trim()} (${huntChannels.join(', ')}, ${huntRegion})`,
      service_line: huntServiceLine === 'auto' ? 'annotation_data' : huntServiceLine,
    });
    onToast(`Saved "${alertName}" to Saved Signal Searches.`);
  }

  async function handleCreateAlert(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !keywords.trim()) return;
    await onDiscoveryAction({
      action: 'create_alert',
      name: name.trim(),
      query_keywords: keywords.trim(),
      service_line: serviceLine,
    });
    setName('');
    setKeywords('');
    onToast('Saved new prospect discovery alert.');
  }

  async function handleRunAlert(alert: DiscoveryAlert) {
    setRunningAlertId(alert.id);
    try {
      const res = await onDiscoveryAction({
        action: 'run_alert',
        alert_id: alert.id,
      });
      const count = Number(res.count || 0);
      onToast(
        count > 0
          ? `Added ${count} new signal match${count === 1 ? '' : 'es'} to the review queue.`
          : 'Scan finished — no new unique domains found.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Discovery scan failed.', true);
    } finally {
      setRunningAlertId(null);
    }
  }

  async function handleAddManualMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!mCompany.trim() || !mSignal.trim()) return;
    await onDiscoveryAction({
      action: 'add_match',
      company_name: mCompany.trim(),
      website: mWebsite.trim(),
      source_url: mSourceUrl.trim(),
      buying_signal: mSignal.trim(),
      service_line: mService,
    });
    setMCompany('');
    setMWebsite('');
    setMSourceUrl('');
    setMSignal('');
    setShowManualMatch(false);
    setTab('pending');
    onToast('Added signal to discovery review queue.');
  }

  async function handleQualify(match: DiscoveryMatch) {
    const chosenOwner = assignOwnerMap[match.id] || currentUser.id;
    await onDiscoveryAction({
      action: 'qualify_match',
      match_id: match.id,
      owner_id: canAssign ? chosenOwner : currentUser.id,
    });
    onToast(`Qualified "${match.company_name}" → added Company & Qualified Opportunity.`);
  }

  async function handleDismiss(match: DiscoveryMatch) {
    await onDiscoveryAction({
      action: 'dismiss_match',
      match_id: match.id,
    });
    onToast(`Dismissed "${match.company_name}".`);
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
            <span className="kicker-muted">06 /</span> AI LEAD HUNTER &amp; DISCOVERY
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Describe your requirement, <span className="serif">auto-scrape the pipeline.</span>
          </h2>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setShowManualMatch((v) => !v)}
        >
          <Plus size={14} /> Add Manual Signal
        </button>
      </div>

      {!hasGeminiKey && (
        <div className="banner banner-warn" style={{ marginBottom: 16 }}>
          <span>
            Add a shared <strong>Gemini API key</strong> in <strong>Team &amp; Settings</strong> to
            run multi-channel AI Auto-Scraping across Google Search, Facebook, and Instagram.
          </span>
        </div>
      )}

      {/* ==================== AI PROMPT-TO-PIPELINE AUTO-SCRAPER STUDIO ==================== */}
      <section
        className="card card-pad"
        style={{
          marginBottom: 20,
          background: 'linear-gradient(180deg, #ffffff 0%, #f6f8fc 100%)',
          borderColor: 'rgba(21, 72, 237, 0.2)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <div>
            <p className="kicker" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Sparkles size={13} /> PROMPT-TO-PIPELINE AUTO-SCRAPER
            </p>
            <h3 style={{ margin: '4px 0 2px', fontSize: 18, color: 'var(--ink)' }}>
              Automatically hunt companies across Google Search, Facebook &amp; Instagram
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
              Enter any pipeline requirement — Gemini constructs search queries for each platform,
              discovers matching companies, live-crawls their websites for emails &amp; LinkedIn,
              and drafts personalized outreach pitches ready for your pipeline.
            </p>
          </div>
        </div>

        <form onSubmit={handleRunAutoHunt} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="field">
            <label>Construct Your Prompt or Pipeline Requirement *</label>
            <textarea
              className="textarea"
              required
              style={{ minHeight: 74, background: '#fff', fontSize: 14 }}
              placeholder="e.g. AI labs partnerships needing multimodal data annotation, RLHF evaluation, or domain-expert QA in US & Southeast Asia..."
              value={huntPrompt}
              onChange={(e) => setHuntPrompt(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              <span style={{ fontSize: 11.5, color: 'var(--muted)', alignSelf: 'center' }}>
                Examples:
              </span>
              {EXAMPLE_PROMPTS.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  className="chip-toggle"
                  style={{ fontSize: 11.5, padding: '3px 9px' }}
                  onClick={() => setHuntPrompt(ex)}
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          {/* Scraping Channels */}
          <div className="field">
            <label>Auto-Scrape Channels</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {CHANNEL_META.map((ch) => {
                const active = huntChannels.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    className={`chip-toggle ${active ? 'selected' : ''}`}
                    style={{ padding: '7px 12px', gap: 7 }}
                    onClick={() => toggleChannel(ch.id)}
                  >
                    <Globe size={13} />
                    <strong>{ch.label}</strong>
                    <span style={{ fontSize: 11, opacity: 0.8 }}>· {ch.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Options Grid */}
          <div className="form-grid-3">
            <div className="field">
              <label>Target ACES Service Line</label>
              <select
                className="select"
                value={huntServiceLine}
                onChange={(e) => setHuntServiceLine(e.target.value as ServiceLine | 'auto')}
              >
                <option value="auto">Auto-match best ACES fit from prompt</option>
                {SERVICE_LINES.map((sl) => (
                  <option key={sl.id} value={sl.id}>
                    {sl.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>Target Region / Market</label>
              <input
                className="input"
                placeholder="e.g. Global, US & Europe, Philippines / SEA"
                value={huntRegion}
                onChange={(e) => setHuntRegion(e.target.value)}
              />
            </div>

            <div className="field">
              <label>Companies to Find</label>
              <select
                className="select"
                value={huntCount}
                onChange={(e) => setHuntCount(Number(e.target.value))}
              >
                <option value={4}>4 companies (fastest)</option>
                <option value={6}>6 companies (balanced)</option>
                <option value={9}>9 companies (broad)</option>
                <option value={12}>12 companies (deep hunt)</option>
              </select>
            </div>

            <div className="field">
              <label>Pipeline Action Mode</label>
              <select
                className="select"
                value={autoSaveMode}
                onChange={(e) =>
                  setAutoSaveMode(e.target.value as 'review_first' | 'auto_add_pipeline')
                }
              >
                <option value="review_first">Review &amp; pick leads before adding</option>
                <option value="auto_add_pipeline">
                  Auto-add all new leads straight to Companies &amp; Pipeline
                </option>
              </select>
            </div>

            <div className="field">
              <label>Assign Discovered Leads To</label>
              <select
                className="select"
                disabled={!canAssign}
                value={huntOwnerId}
                onChange={(e) => setHuntOwnerId(e.target.value)}
              >
                {activeTeam.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({ROLE_LABELS[m.role]})
                  </option>
                ))}
              </select>
            </div>

            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  paddingTop: 18,
                }}
              >
                <input
                  type="checkbox"
                  checked={deepScrapeWebsites}
                  onChange={(e) => setDeepScrapeWebsites(e.target.checked)}
                />
                Deep-crawl websites for live emails &amp; LinkedIn
              </label>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              paddingTop: 4,
            }}
          >
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!huntPrompt.trim()}
              onClick={handleSavePromptAsAlert}
            >
              <Plus size={13} /> Save Prompt as Recurring Alert
            </button>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={hunting || !huntPrompt.trim() || !hasGeminiKey}
            >
              <Sparkles size={15} />{' '}
              {hunting
                ? `Scraping ${huntChannels.join(', ')}…`
                : 'Run Multi-Channel Auto-Scrape'}
            </button>
          </div>
        </form>

        {hunting && (
          <div style={{ marginTop: 16 }}>
            <AcesLoader
              variant="card"
              title="AI Lead Hunter is auto-scraping matching companies…"
              estimatedMs={14000}
              steps={[
                `Constructing Google, Facebook & Instagram queries for "${huntPrompt.slice(0, 46)}"…`,
                `Scraping matching businesses across ${huntChannels.join(', ')}…`,
                deepScrapeWebsites
                  ? 'Live-crawling discovered websites for verified emails, phones & LinkedIn…'
                  : 'Deduplicating & verifying cross-channel company links…',
                'Auto-drafting pipeline opportunities & tailored outreach pitches…',
              ]}
            />
          </div>
        )}

        {huntErr && (
          <div
            className="banner banner-danger"
            style={{
              marginTop: 12,
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 8,
            }}
          >
            <div>
              <strong>{huntErr}</strong>
            </div>
            {huntUnconfirmedSave && (
              <div
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(255, 255, 255, 0.72)',
                  border: '1px solid rgba(200, 45, 70, 0.25)',
                  fontSize: 12.5,
                  color: 'var(--ink)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <span>
                  <strong>Unconfirmed save:</strong> Auto-add to pipeline was enabled, so some leads
                  may have already been saved on the server before this failure. Refresh and check
                  Companies / Pipeline before retrying.
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    await onRefreshWorkspace();
                    onToast('Refreshed workspace — check Companies & Pipeline for any saved leads.');
                  }}
                >
                  Refresh &amp; Check Saved Leads
                </button>
              </div>
            )}
          </div>
        )}

        {/* ==================== LIVE AUTO-SCRAPE RESULTS ==================== */}
        {huntResult && (
          <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {huntResult.warnings && huntResult.warnings.length > 0 && (
              <div
                className={`banner ${huntResult.leads.length > 0 ? 'banner-warn' : 'banner-danger'}`}
                style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}
              >
                <strong>
                  {huntResult.leads.length > 0
                    ? `Partial results preserved (${huntResult.leads.length} lead${huntResult.leads.length === 1 ? '' : 's'} returned):`
                    : 'No leads returned — selected channel(s) timed out or failed:'}
                </strong>
                {huntResult.warnings.map((w, idx) => (
                  <div key={idx} style={{ fontSize: 12.5 }}>
                    • {w}
                  </div>
                ))}
              </div>
            )}

            {huntResult.auto_saved && (
              <div className="banner banner-ok">
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span>
                  <strong>Confirmed saved to CRM:</strong>{' '}
                  {huntResult.auto_saved.companiesCreated} companies,{' '}
                  {huntResult.auto_saved.contactsCreated} contacts, and{' '}
                  {huntResult.auto_saved.opportunitiesCreated} pipeline opportunities created
                  {huntResult.auto_saved.skippedDuplicates > 0
                    ? ` (${huntResult.auto_saved.skippedDuplicates} duplicates skipped)`
                    : ''}
                  .
                </span>
              </div>
            )}

            {/* Strategy & Channel Breakdown */}
            <div className="card card-pad" style={{ background: '#fff' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                  marginBottom: 8,
                }}
              >
                <div>
                  <strong style={{ fontSize: 14, color: 'var(--ink)' }}>
                    Gemini Scraping Plan &amp; Channel Results
                  </strong>
                  {huntResult.run_id && (
                    <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                      Run {huntResult.run_id} · Plan {(huntResult.timings.planning_ms / 1000).toFixed(1)}s ·
                      Crawl {(huntResult.timings.website_crawl_ms / 1000).toFixed(1)}s
                      {huntResult.timings.saving_ms > 0
                        ? ` · Save ${(huntResult.timings.saving_ms / 1000).toFixed(1)}s`
                        : ''}{' '}
                      · Total {(huntResult.timings.total_ms / 1000).toFixed(1)}s
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(huntResult.channel_outcomes || []).map((co) => {
                    const label =
                      co.channel === 'google'
                        ? 'Google'
                        : co.channel === 'facebook'
                          ? 'Facebook'
                          : co.channel === 'x'
                            ? 'X (Twitter)'
                            : 'Instagram';
                    const pillClass =
                      co.status === 'completed'
                        ? 'pill-blue'
                        : co.status === 'timed_out'
                          ? 'pill-warn'
                          : 'pill-danger';
                    return (
                      <span
                        key={co.channel}
                        className={`pill ${pillClass} mono`}
                        style={{ fontSize: 11 }}
                        title={co.error || `${label} completed in ${(co.elapsed_ms / 1000).toFixed(1)}s`}
                      >
                        {label}:{' '}
                        {co.status === 'completed'
                          ? `${co.count} (${(co.elapsed_ms / 1000).toFixed(1)}s)`
                          : co.status === 'timed_out'
                            ? `Timed out (${(co.elapsed_ms / 1000).toFixed(1)}s)`
                            : 'Failed'}
                      </span>
                    );
                  })}
                  <span className="pill pill-ok mono" style={{ fontSize: 11 }}>
                    Websites Crawled: {huntResult.channel_stats.websites_crawled}
                  </span>
                  <span className="pill pill-ok mono" style={{ fontSize: 11 }}>
                    Live Emails: {huntResult.channel_stats.live_emails_found}
                  </span>
                  {huntResult.grounded && (
                    <span className="pill pill-ok" style={{ fontSize: 11 }}>
                      Google Search Grounded ✓
                    </span>
                  )}
                </div>
              </div>

              <div style={{ fontSize: 13, color: 'var(--ink-2)', marginBottom: 6 }}>
                <strong>Strategy:</strong> {huntResult.plan.summary}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 8 }}>
                <strong>ICP:</strong> {huntResult.plan.ideal_customer_profile}
              </div>

              <div className="form-grid-3" style={{ gap: 8 }}>
                {huntResult.plan.google_queries.length > 0 && (
                  <div style={{ fontSize: 11.5, background: 'var(--paper)', padding: 8, borderRadius: 8 }}>
                    <strong style={{ display: 'block', marginBottom: 3 }}>Google Queries</strong>
                    {huntResult.plan.google_queries.map((q, i) => (
                      <div key={i} className="mono" style={{ color: 'var(--muted)', marginBottom: 2 }}>
                        • {q}
                      </div>
                    ))}
                  </div>
                )}
                {huntResult.plan.x_queries && huntResult.plan.x_queries.length > 0 && (
                  <div style={{ fontSize: 11.5, background: 'var(--paper)', padding: 8, borderRadius: 8 }}>
                    <strong style={{ display: 'block', marginBottom: 3 }}>X (Twitter) Queries</strong>
                    {huntResult.plan.x_queries.map((q, i) => (
                      <div key={i} className="mono" style={{ color: 'var(--muted)', marginBottom: 2 }}>
                        • {q}
                      </div>
                    ))}
                  </div>
                )}
                {huntResult.plan.facebook_queries.length > 0 && (
                  <div style={{ fontSize: 11.5, background: 'var(--paper)', padding: 8, borderRadius: 8 }}>
                    <strong style={{ display: 'block', marginBottom: 3 }}>Facebook Queries</strong>
                    {huntResult.plan.facebook_queries.map((q, i) => (
                      <div key={i} className="mono" style={{ color: 'var(--muted)', marginBottom: 2 }}>
                        • {q}
                      </div>
                    ))}
                  </div>
                )}
                {huntResult.plan.instagram_queries.length > 0 && (
                  <div style={{ fontSize: 11.5, background: 'var(--paper)', padding: 8, borderRadius: 8 }}>
                    <strong style={{ display: 'block', marginBottom: 3 }}>Instagram Queries</strong>
                    {huntResult.plan.instagram_queries.map((q, i) => (
                      <div key={i} className="mono" style={{ color: 'var(--muted)', marginBottom: 2 }}>
                        • {q}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Bulk Add Selected Bar */}
            {huntResult.leads.length > 0 && (
              <div
                className="banner"
                style={{
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                  background: 'var(--blue-soft)',
                  borderColor: 'rgba(21, 72, 237, 0.25)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={addableHuntedLeads.length === 0}
                    onClick={toggleSelectAllLeads}
                  >
                    {addableHuntedLeads.length > 0 &&
                    addableHuntedLeads.every((l) => selectedLeadSet.has(l.id))
                      ? 'Unselect All'
                      : `Select All New (${addableHuntedLeads.length})`}
                  </button>
                  <span className="pill pill-ink mono">
                    {selectedLeadIds.length} selected of {huntResult.leads.length} found
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={savingBatch || selectedLeadIds.length === 0}
                    onClick={handleSaveSelectedHuntedLeads}
                  >
                    <CheckCircle2 size={13} />{' '}
                    {savingBatch
                      ? 'Adding to Pipeline…'
                      : `Add Selected to Companies & Pipeline (${selectedLeadIds.length})`}
                  </button>
                </div>
              </div>
            )}

            {/* Discovered Company Cards */}
            {huntResult.leads.length === 0 ? (
              <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--muted)' }}>
                No matching businesses were returned. Try broadening your prompt or region.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {huntResult.leads.map((lead) => {
                  const isSaved = savedLeadSet.has(lead.id);
                  const isSelected = selectedLeadSet.has(lead.id);
                  const draftExpanded = expandedDraftId === lead.id;

                  return (
                    <article
                      key={lead.id}
                      className="card card-pad"
                      style={{
                        background: isSelected ? 'var(--blue-soft)' : '#fff',
                        borderColor: isSelected ? 'var(--blue)' : undefined,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 12,
                          flexWrap: 'wrap',
                          alignItems: 'flex-start',
                          marginBottom: 8,
                        }}
                      >
                        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                          <input
                            type="checkbox"
                            style={{ marginTop: 4 }}
                            disabled={lead.is_duplicate || isSaved}
                            checked={isSelected}
                            onChange={() => toggleLeadSelection(lead.id)}
                          />
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 15.5, color: 'var(--ink)' }}>
                                {lead.company_name}
                              </strong>
                              {lead.priority && (
                                <span
                                  className={`pill mono ${
                                    lead.priority === 'P0' ? 'pill-danger' : 'pill-blue'
                                  }`}
                                  style={{ fontSize: 10 }}
                                >
                                  {lead.priority}
                                </span>
                              )}
                              {lead.discovered_via.map((ch) => (
                                <span
                                  key={ch}
                                  className="pill pill-ink"
                                  style={{ fontSize: 10, textTransform: 'uppercase' }}
                                >
                                  {ch}
                                </span>
                              ))}
                              {lead.live_crawled && (
                                <span className="pill pill-ok" style={{ fontSize: 10 }}>
                                  Website Crawled ✓
                                </span>
                              )}
                              {lead.is_duplicate && (
                                <span className="pill pill-warn" style={{ fontSize: 10 }}>
                                  Already in CRM
                                </span>
                              )}
                              {isSaved && (
                                <span className="pill pill-ok" style={{ fontSize: 10 }}>
                                  Added to Pipeline ✓
                                </span>
                              )}
                            </div>

                            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4, fontSize: 12 }}>
                              {lead.website && (
                                <a
                                  href={lead.website}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mono"
                                  style={{ color: 'var(--blue)', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                                >
                                  {lead.domain || lead.website} <ExternalLink size={11} />
                                </a>
                              )}
                              {lead.instagram_url && (
                                <a
                                  href={lead.instagram_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mono"
                                  style={{ color: 'var(--blue)' }}
                                >
                                  Instagram ↗
                                </a>
                              )}
                              {lead.facebook_url && (
                                <a
                                  href={lead.facebook_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mono"
                                  style={{ color: 'var(--blue)' }}
                                >
                                  Facebook ↗
                                </a>
                              )}
                              {lead.x_url && (
                                <a
                                  href={lead.x_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mono"
                                  style={{ color: 'var(--blue)' }}
                                >
                                  X ↗
                                </a>
                              )}
                              <span style={{ color: 'var(--muted)' }}>
                                {lead.industry} · {lead.region}
                                {lead.recent_funding ? ` · ${lead.recent_funding}` : ''}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span className="mono" style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 13 }}>
                            {formatCurrency(lead.recommended_opp_value)}
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() =>
                              setExpandedDraftId(draftExpanded ? null : lead.id)
                            }
                          >
                            {draftExpanded ? 'Hide Pitch' : 'Preview Pitch'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={savingSingleId === lead.id || (isSaved && !lead.is_duplicate)}
                            onClick={() => handleSaveLeadAndPitch(lead)}
                          >
                            <Send size={12} />{' '}
                            {savingSingleId === lead.id
                              ? 'Saving…'
                              : lead.is_duplicate
                                ? 'Open & Pitch →'
                                : isSaved
                                  ? 'Saved ✓'
                                  : 'Save & Pitch →'}
                          </button>
                        </div>
                      </div>

                      <div style={{ paddingLeft: 24, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          {lead.service_fit.map((sf) => (
                            <span key={sf} className="pill pill-blue" style={{ fontSize: 10.5 }}>
                              {SERVICE_LINE_MAP[sf]?.shortLabel}
                            </span>
                          ))}
                          <span className="pill" style={{ fontSize: 10.5 }}>
                            Opp: {lead.recommended_opp_title}
                          </span>
                        </div>

                        <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>
                          <strong>Why it fits:</strong> {lead.buying_signal}
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--blue)' }}>
                          <strong>Recommended Pilot:</strong> {lead.proposed_pitch}
                        </div>

                        <SourceEvidenceBox
                          sourceUrl={lead.source_url || lead.website}
                          postTitle={lead.source_post_title}
                          postExcerpt={lead.source_post_excerpt}
                          postedAt={lead.source_posted_at}
                        />

                        {(lead.emails.length > 0 ||
                          lead.phones.length > 0 ||
                          lead.linkedin_urls.length > 0) && (
                          <div
                            className="mono"
                            style={{
                              display: 'flex',
                              gap: 10,
                              flexWrap: 'wrap',
                              fontSize: 11.5,
                              color: 'var(--muted)',
                              paddingTop: 2,
                            }}
                          >
                            {lead.emails.slice(0, 3).map((em) => (
                              <span key={em} style={{ color: 'var(--ink)' }}>
                                ✉ {em}
                              </span>
                            ))}
                            {lead.phones.slice(0, 2).map((ph) => (
                              <span key={ph} style={{ color: 'var(--ok)' }}>
                                ☎ {ph}
                              </span>
                            ))}
                            {lead.linkedin_urls.slice(0, 2).map((li) => (
                              <a key={li} href={li} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)' }}>
                                LinkedIn ↗
                              </a>
                            ))}
                          </div>
                        )}

                        {draftExpanded && (
                          <div
                            style={{
                              marginTop: 6,
                              padding: 10,
                              borderRadius: 8,
                              background: 'var(--paper)',
                              border: '1px solid var(--line)',
                              fontSize: 12.5,
                            }}
                          >
                            <div style={{ fontWeight: 700, marginBottom: 4 }}>
                              Auto-Drafted {lead.draft_outreach.channel.toUpperCase()} Pitch —{' '}
                              {lead.draft_outreach.subject}
                            </div>
                            <div style={{ whiteSpace: 'pre-wrap', color: 'var(--ink-2)' }}>
                              {lead.draft_outreach.body}
                            </div>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {showManualMatch && (
        <form
          onSubmit={handleAddManualMatch}
          className="card card-pad"
          style={{ marginBottom: 18, background: 'var(--blue-tint)' }}
        >
          <p className="kicker" style={{ marginBottom: 10 }}>
            ADD DISCOVERED SIGNAL TO REVIEW QUEUE
          </p>
          <div className="form-grid">
            <input
              className="input"
              required
              placeholder="Company name *"
              value={mCompany}
              onChange={(e) => setMCompany(e.target.value)}
            />
            <input
              className="input"
              placeholder="Website (https://...)"
              value={mWebsite}
              onChange={(e) => setMWebsite(e.target.value)}
            />
            <input
              className="input"
              placeholder="Signal source URL (RFP, hiring post, LinkedIn)"
              value={mSourceUrl}
              onChange={(e) => setMSourceUrl(e.target.value)}
            />
            <select
              className="select"
              value={mService}
              onChange={(e) => setMService(e.target.value as ServiceLine)}
            >
              {SERVICE_LINES.map((sl) => (
                <option key={sl.id} value={sl.id}>
                  {sl.label}
                </option>
              ))}
            </select>
            <input
              className="input col-span-2"
              required
              placeholder="Buying signal (e.g. Open call for egocentric data collection partner) *"
              value={mSignal}
              onChange={(e) => setMSignal(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowManualMatch(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              Add to Review Queue
            </button>
          </div>
        </form>
      )}

      <div className="split-wide">
        {/* Review Queue */}
        <section className="card">
          <div className="card-head">
            <h3 className="card-title">Discovery Review Queue</h3>
            <div className="tabs">
              <button
                type="button"
                className={`tab-btn ${tab === 'pending' ? 'active' : ''}`}
                onClick={() => setTab('pending')}
              >
                Pending ({matches.filter((m) => m.status === 'pending').length})
              </button>
              <button
                type="button"
                className={`tab-btn ${tab === 'qualified' ? 'active' : ''}`}
                onClick={() => setTab('qualified')}
              >
                Qualified ({matches.filter((m) => m.status === 'qualified').length})
              </button>
              <button
                type="button"
                className={`tab-btn ${tab === 'dismissed' ? 'active' : ''}`}
                onClick={() => setTab('dismissed')}
              >
                Dismissed ({matches.filter((m) => m.status === 'dismissed').length})
              </button>
            </div>
          </div>

          {runningAlertId && (
            <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)' }}>
              <AcesLoader
                variant="compact"
                title="Running Gemini signal scan…"
                estimatedMs={6500}
                steps={[
                  'Searching live buying signals for your saved alert…',
                  'Filtering duplicates against existing ACES CRM domains…',
                  'Populating review queue with fresh leads…',
                ]}
              />
            </div>
          )}

          {visibleMatches.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>
              No {tab} discovery matches. Run the AI Auto-Scraper above or scan a saved alert to
              populate fresh leads.
            </div>
          ) : (
            <div>
              {visibleMatches.map((m) => (
                <div
                  key={m.id}
                  style={{
                    padding: '16px 20px',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                      alignItems: 'center',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15, color: 'var(--ink)' }}>{m.company_name}</strong>
                      {m.domain && (
                        <a
                          href={m.website || `https://${m.domain}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mono"
                          style={{ fontSize: 12, color: 'var(--blue)', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                        >
                          {m.domain} <ExternalLink size={11} />
                        </a>
                      )}
                      <span className="pill pill-blue">
                        {SERVICE_LINE_MAP[m.service_line]?.shortLabel}
                      </span>
                    </div>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {formatRelativeDate(m.created_at)}
                    </span>
                  </div>

                  <div style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>
                    <strong>Signal:</strong> {m.buying_signal}
                  </div>
                  {m.snippet && (
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{m.snippet}</div>
                  )}

                  {m.status === 'pending' && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        paddingTop: 6,
                      }}
                    >
                      {canAssign ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>Assign to:</span>
                          <select
                            className="select"
                            style={{ width: 205, padding: '5px 8px', fontSize: 12 }}
                            value={assignOwnerMap[m.id] || currentUser.id}
                            onChange={(e) =>
                              setAssignOwnerMap((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                          >
                            {activeTeam.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.full_name} ({ROLE_LABELS[t.role]})
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                          Qualifying assigns this lead to you
                        </span>
                      )}

                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleDismiss(m)}
                        >
                          <XCircle size={13} /> Dismiss
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleQualify(m)}
                        >
                          <CheckCircle2 size={13} /> Qualify &amp; Assign
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Saved Alerts Sidebar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card card-pad">
            <h3 className="card-title" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Radar size={16} style={{ color: 'var(--blue)' }} /> Save New Discovery Alert
            </h3>
            <form onSubmit={handleCreateAlert} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="field">
                <label>Alert Name</label>
                <input
                  className="input"
                  required
                  placeholder="e.g. Egocentric Video Data Calls"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Signal Keywords</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 68 }}
                  required
                  placeholder='e.g. "annotation vendor needed" OR "egocentric data collection"'
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Target ACES Service Line</label>
                <select
                  className="select"
                  value={serviceLine}
                  onChange={(e) => setServiceLine(e.target.value as ServiceLine)}
                >
                  {SERVICE_LINES.map((sl) => (
                    <option key={sl.id} value={sl.id}>
                      {sl.label}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={14} /> Save Alert
              </button>
            </form>
          </section>

          <section className="card">
            <div className="card-head">
              <h3 className="card-title">Saved Signal Searches ({alerts.length})</h3>
            </div>
            <div>
              {alerts.map((al) => (
                <div
                  key={al.id}
                  style={{
                    padding: '13px 16px',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ color: 'var(--ink)', fontSize: 13.5 }}>{al.name}</strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: 4, minHeight: 24 }}
                      onClick={() =>
                        onDiscoveryAction({ action: 'delete_alert', alert_id: al.id })
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                    {al.query_keywords}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginTop: 4,
                    }}
                  >
                    <span className="pill pill-blue" style={{ fontSize: 10.5 }}>
                      {SERVICE_LINE_MAP[al.service_line]?.shortLabel}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={runningAlertId === al.id}
                      onClick={() => handleRunAlert(al)}
                    >
                      <Sparkles size={12} />{' '}
                      {runningAlertId === al.id ? 'Scanning…' : 'Run Gemini Scan'}
                    </button>
                  </div>
                  {al.last_run_at && (
                    <div style={{ fontSize: 11, color: 'var(--muted-2)' }}>
                      Last scanned {formatRelativeDate(al.last_run_at)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
