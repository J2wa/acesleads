'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  Gauge,
  History,
  MailCheck,
  MessageSquare,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import ContactFinderPanel from './ContactFinderPanel';
import DealCoachTool from './DealCoachTool';
import DeepResearchTool from './DeepResearchTool';
import LeadScorePanel from './LeadScorePanel';
import ReplyClassifierTool from './ReplyClassifierTool';
import SequenceTool from './SequenceTool';
import SourceEvidenceBox from './SourceEvidenceBox';
import {
  CHANNEL_LABEL_MAP,
  formatCurrency,
  formatShortDate,
  SERVICE_LINE_MAP,
  STAGE_LABEL_MAP,
} from '@/lib/constants';
import {
  computeCompanyResearchReadiness,
  downloadCompanyProfilePdf,
  openPrintableCompanyProfile,
} from '@/lib/company-pdf';
import type {
  Company,
  CompanyContactSearchResult,
  CompanyIntelProfile,
  CompanyOfferFitCheck,
  Contact,
  FollowUpSequence,
  LeadDecisionScore,
  Opportunity,
  OutreachChannel,
  OutreachLog,
  ReplyClassificationResult,
  TeamMember,
  TemplateServiceLine,
} from '@/lib/types';

interface CompanyProfileViewProps {
  company: Company | null;
  companies: Company[];
  currentUser: TeamMember;
  team: TeamMember[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  companyIntel: Record<string, CompanyIntelProfile>;
  hasGeminiKey: boolean;
  onSelectCompany: (companyId: string) => void;
  onOpenCompanyDrawer: (companyId: string) => void;
  onUpdateCompany: (id: string, patch: Partial<Company>) => Promise<void>;
  onDeleteCompany?: (id: string) => Promise<void>;
  onCreateContact: (payload: Partial<Contact>) => Promise<Contact>;
  onUpdateContact: (id: string, patch: Partial<Contact>) => Promise<Contact>;
  onUpdateOpportunity: (id: string, patch: Partial<Opportunity>) => Promise<void>;
  onUpdateOutreach: (id: string, patch: Partial<OutreachLog>) => Promise<void>;
  onDeleteOutreach?: (id: string) => Promise<void>;
  onSaveCompanyIntel: (
    companyId: string,
    payload: {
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
      research_status?: 'draft' | 'in_progress' | 'ready';
      company_patch?: Partial<Company>;
    }
  ) => Promise<void>;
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

type ProfileToolTab = 'scorer' | 'research' | 'coach' | 'sequence' | 'reply';

function pct(v: number): string {
  return `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export default function CompanyProfileView({
  company,
  companies,
  currentUser,
  team,
  contacts,
  opportunities,
  outreachLogs,
  companyIntel,
  hasGeminiKey,
  onSelectCompany,
  onOpenCompanyDrawer,
  onUpdateCompany,
  onDeleteCompany,
  onCreateContact,
  onUpdateContact,
  onUpdateOpportunity,
  onUpdateOutreach,
  onDeleteOutreach,
  onSaveCompanyIntel,
  onOpenComposer,
  onToast,
}: CompanyProfileViewProps) {
  const [activeTool, setActiveTool] = useState<ProfileToolTab>('scorer');
  const [runningFitCheck, setRunningFitCheck] = useState(false);
  const [fitError, setFitError] = useState('');
  const [showFitHistory, setShowFitHistory] = useState(false);

  const activeCompany = company || companies[0] || null;

  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);
  const intel = activeCompany ? companyIntel[activeCompany.id] || null : null;

  const companyContacts = useMemo(
    () => (activeCompany ? contacts.filter((c) => c.company_id === activeCompany.id) : []),
    [contacts, activeCompany]
  );
  const companyOpps = useMemo(
    () => (activeCompany ? opportunities.filter((o) => o.company_id === activeCompany.id) : []),
    [opportunities, activeCompany]
  );
  const companyLogs = useMemo(
    () =>
      activeCompany
        ? outreachLogs
            .filter((l) => l.company_id === activeCompany.id)
            .sort((a, b) => b.sent_at.localeCompare(a.sent_at))
        : [],
    [outreachLogs, activeCompany]
  );

  const readiness = useMemo(() => {
    if (!activeCompany) return null;
    return computeCompanyResearchReadiness(
      activeCompany,
      companyContacts,
      intel,
      companyOpps,
      companyLogs
    );
  }, [activeCompany, companyContacts, intel, companyOpps, companyLogs]);

  if (!activeCompany || !readiness) {
    return (
      <div className="card" style={{ padding: 36, textAlign: 'center' }}>
        <Building2 size={28} style={{ color: 'var(--muted-2)', marginBottom: 8 }} />
        <h3 style={{ margin: '0 0 6px', color: 'var(--ink)' }}>No Companies Yet</h3>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Scrape or add a company first to build and export its Company Research Profile.
        </p>
      </div>
    );
  }

  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const canEditCompany =
    canAssign || !activeCompany.owner_id || activeCompany.owner_id === currentUser.id;
  const owner = activeCompany.owner_id ? teamMap.get(activeCompany.owner_id) || null : null;
  const primaryContact = companyContacts.find((c) => c.is_primary) || companyContacts[0];
  const savedFit = intel?.fit_check || null;
  const fitData = savedFit?.data || null;
  const fitServiceMeta =
    fitData && fitData.recommended_service_line !== 'none'
      ? SERVICE_LINE_MAP[fitData.recommended_service_line]
      : null;

  async function handleRunAndSaveFitCheck() {
    if (!activeCompany) return;
    setRunningFitCheck(true);
    setFitError('');
    try {
      const res = await fetch('/api/ai/fit-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: activeCompany.id,
          opportunity_id: companyOpps[0]?.id,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        fitCheck?: CompanyOfferFitCheck;
        fit_check?: CompanyOfferFitCheck;
        error?: string;
      };
      const fc = json.fitCheck || json.fit_check;
      if (!res.ok || !fc) {
        throw new Error(json.error || `Fit Check failed (HTTP ${res.status}).`);
      }

      const builtSignal =
        fc.what_they_need.length > 0 ? fc.what_they_need.join(' · ') : fc.honest_assessment;

      await onSaveCompanyIntel(activeCompany.id, {
        fit_check: fc,
        company_patch:
          fc.verdict !== 'skip'
            ? {
                buying_signal: builtSignal,
                proposed_pitch: fc.recommended_pilot_offer || fc.what_we_can_offer[0] || activeCompany.proposed_pitch,
                ...(fc.recommended_service_line !== 'none'
                  ? { service_fit: [fc.recommended_service_line] }
                  : {}),
              }
            : undefined,
      });
      onToast(
        savedFit
          ? `Updated & saved Fit Check for ${activeCompany.name}.`
          : `Saved Fit Check for ${activeCompany.name} to Company Profile.`
      );
    } catch (err) {
      setFitError(err instanceof Error ? err.message : 'Fit Check failed.');
    } finally {
      setRunningFitCheck(false);
    }
  }

  function handleExportPdf() {
    if (!activeCompany) return;
    const filename = downloadCompanyProfilePdf({
      company: activeCompany,
      contacts: companyContacts,
      opportunities: companyOpps,
      outreachLogs: companyLogs,
      intel,
      owner,
      exportedBy: currentUser.full_name,
    });
    onToast(`Downloaded PDF: ${filename}`);
  }

  function handlePrintRichPdf() {
    if (!activeCompany) return;
    openPrintableCompanyProfile({
      company: activeCompany,
      contacts: companyContacts,
      opportunities: companyOpps,
      outreachLogs: companyLogs,
      intel,
      owner,
      exportedBy: currentUser.full_name,
    });
  }

  return (
    <div className="stack">
      {/* Top Company Profile Header + Switcher + PDF Export */}
      <div className="card" style={{ padding: '18px 20px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: 240, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <span className="kicker">
                <Building2 size={13} /> COMPANY RESEARCH PROFILE
              </span>
              <select
                className="select"
                style={{ width: 'auto', minWidth: 220, padding: '4px 10px', fontSize: 12.5, fontWeight: 600 }}
                value={activeCompany.id}
                onChange={(e) => onSelectCompany(e.target.value)}
                aria-label="Switch company profile"
              >
                {companies.map((c) => {
                  const hasSaved = Boolean(companyIntel[c.id]?.fit_check || companyIntel[c.id]?.deep_research || companyIntel[c.id]?.lead_score);
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} {hasSaved ? '★ (Intel Saved)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <h2 style={{ margin: '0 0 6px', fontSize: 24, color: 'var(--ink)', letterSpacing: '-0.02em' }}>
              {activeCompany.name}
            </h2>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5, color: 'var(--muted)' }}>
              {activeCompany.priority && (
                <span className={`pill mono ${activeCompany.priority === 'P0' ? 'pill-danger' : activeCompany.priority === 'P1' ? 'pill-blue' : ''}`}>
                  {activeCompany.priority}
                </span>
              )}
              <span className="pill">{activeCompany.fit_tier} fit</span>
              {activeCompany.website && (
                <a
                  href={activeCompany.website}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--blue)', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600 }}
                >
                  {activeCompany.domain || activeCompany.website} <ExternalLink size={12} />
                </a>
              )}
              {activeCompany.x_url && (
                <a
                  href={activeCompany.x_url}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11 }}
                >
                  X ↗
                </a>
              )}
              {activeCompany.instagram_url && (
                <a
                  href={activeCompany.instagram_url}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11 }}
                >
                  Instagram ↗
                </a>
              )}
              {activeCompany.facebook_url && (
                <a
                  href={activeCompany.facebook_url}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11 }}
                >
                  Facebook ↗
                </a>
              )}
              {activeCompany.industry && <span>· {activeCompany.industry}</span>}
              {activeCompany.region && <span>· {activeCompany.region}</span>}
              {activeCompany.recent_funding && (
                <span className="mono" style={{ color: 'var(--ok)', fontWeight: 600 }}>
                  · {activeCompany.recent_funding}
                </span>
              )}
              <span>· Owner: <strong>{owner?.full_name || 'Unassigned'}</strong></span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className={`btn btn-sm ${readiness.isWellResearched ? 'btn-ok' : 'btn-secondary'}`}
              onClick={handleExportPdf}
              title={
                readiness.isWellResearched
                  ? 'Company profile is well researched — download complete PDF report'
                  : 'Download draft PDF report (complete more research checklist items for a fuller brief)'
              }
            >
              <Download size={14} />{' '}
              {readiness.isWellResearched ? 'Export Profile PDF' : `Export Draft PDF (${readiness.score}%)`}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handlePrintRichPdf}
              title="Open print-styled executive brief for rich-color Save as PDF"
            >
              <Printer size={14} /> Print / Rich PDF
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onOpenComposer(activeCompany.id, companyOpps[0]?.id)}
            >
              <Send size={13} />{' '}
              {intel?.outreach_draft ? 'Resume Saved Draft' : 'Draft Outreach'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onOpenCompanyDrawer(activeCompany.id)}
            >
              Edit Fields
            </button>
            {onDeleteCompany &&
              (currentUser.role === 'admin' ||
                currentUser.role === 'manager' ||
                !activeCompany.owner_id ||
                activeCompany.owner_id === currentUser.id) && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Delete "${activeCompany.name}" and all linked contacts, pipeline opportunities, and outreach logs? This cannot be undone.`
                      )
                    ) {
                      void onDeleteCompany(activeCompany.id);
                    }
                  }}
                  title="Delete this company record"
                >
                  <Trash2 size={13} /> Delete
                </button>
              )}
          </div>
        </div>

        {intel?.outreach_draft && (
          <div
            style={{
              marginTop: 12,
              padding: '12px 14px',
              borderRadius: 12,
              background: '#eef6ff',
              border: '1px solid var(--line-2)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: 1, minWidth: 240 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                <span className="pill pill-blue" style={{ fontSize: 11 }}>
                  Autosaved Outreach Draft (Unsent)
                </span>
                <span className="muted mono" style={{ fontSize: 11.5 }}>
                  Saved {formatDateTime(intel.outreach_draft.saved_at)}
                  {intel.outreach_draft.saved_by ? ` by ${intel.outreach_draft.saved_by}` : ''}
                </span>
              </div>
              {intel.outreach_draft.subject && (
                <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)' }}>
                  Subject: {intel.outreach_draft.subject}
                </div>
              )}
              {intel.outreach_draft.body && (
                <div
                  className="muted"
                  style={{
                    fontSize: 12.5,
                    marginTop: 3,
                    whiteSpace: 'pre-wrap',
                    maxHeight: 62,
                    overflow: 'hidden',
                  }}
                >
                  {intel.outreach_draft.body.slice(0, 220)}
                  {intel.outreach_draft.body.length > 220 ? '…' : ''}
                </div>
              )}
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onOpenComposer(activeCompany.id, intel.outreach_draft?.opportunity_id || companyOpps[0]?.id)}
            >
              <Send size={13} /> Resume &amp; Send Draft
            </button>
          </div>
        )}

        {/* Research Readiness Bar & 6-Step Checklist */}
        <div className="profile-readiness-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className={`pill ${readiness.isWellResearched ? 'pill-ok' : 'pill-warn'}`}>
                {readiness.score}% Complete
              </span>
              <strong style={{ fontSize: 13.5, color: 'var(--ink)' }}>{readiness.label}</strong>
            </div>
            <span className="mono muted" style={{ fontSize: 11.5 }}>
              {readiness.completedCount}/{readiness.totalCount} research milestones saved
              {intel?.updated_at ? ` · Last updated ${formatDateTime(intel.updated_at)}` : ''}
            </span>
          </div>

          <div className="profile-progress-track">
            <div
              className={`profile-progress-fill ${readiness.isWellResearched ? 'ready' : ''}`}
              style={{ width: `${readiness.score}%` }}
            />
          </div>

          <div className="profile-checklist-grid">
            {readiness.items.map((item) => (
              <div
                key={item.id}
                className={`profile-check-item ${item.done ? 'done' : ''}`}
              >
                <CheckCircle2
                  size={14}
                  style={{
                    color: item.done ? 'var(--ok)' : 'var(--line-2)',
                    flexShrink: 0,
                    marginTop: 2,
                  }}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>
                    {item.label}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.35 }}>
                    {item.detail}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SAVED FIT CHECK — Full Persistent Card with Date, History & One-Click Update */}
      <section className="card" style={{ padding: 18 }}>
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
            <div className="kicker">
              <ShieldCheck size={13} /> SAVED ACES FIT CHECK
            </div>
            <h3 style={{ margin: '4px 0 2px', fontSize: 17, color: 'var(--ink)' }}>
              Can ACES Intelligence Help {activeCompany.name}?
            </h3>
            {savedFit ? (
              <div className="muted mono" style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Clock size={12} />
                Last checked &amp; saved: <strong>{formatDateTime(savedFit.saved_at)}</strong>
                {savedFit.saved_by ? ` by ${savedFit.saved_by}` : ''}
                {fitData?.decision_model ? ` · ${fitData.decision_model}` : ''}
              </div>
            ) : (
              <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                No Fit Check saved for this company yet. Run it once to save the verdict, needs,
                pilot recommendation, and verified citations permanently.
              </p>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {intel?.fit_check_history && intel.fit_check_history.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowFitHistory((v) => !v)}
              >
                <History size={13} /> History ({intel.fit_check_history.length})
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={runningFitCheck || !hasGeminiKey}
              onClick={handleRunAndSaveFitCheck}
            >
              <RefreshCw size={13} className={runningFitCheck ? 'spin' : ''} />{' '}
              {runningFitCheck
                ? 'Running Fit Check…'
                : savedFit
                  ? 'Update / Re-run Fit Check'
                  : 'Run & Save Fit Check'}
            </button>
          </div>
        </div>

        {fitError && (
          <div className="banner banner-danger" style={{ marginBottom: 10 }}>
            {fitError}
          </div>
        )}

        {fitData && (
          <div
            className={`fitcheck-card ${
              fitData.verdict === 'approach'
                ? 'fitcheck-go'
                : fitData.verdict === 'skip'
                  ? 'fitcheck-skip'
                  : 'fitcheck-review'
            }`}
          >
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
              {fitData.verdict === 'approach' ? (
                <span className="pill pill-ok">
                  <ShieldCheck size={12} /> APPROACH (GO) · {pct(fitData.can_aces_help_probability)} fit
                </span>
              ) : fitData.verdict === 'skip' ? (
                <span className="pill pill-danger">
                  <Ban size={12} /> SKIP · {pct(fitData.can_aces_help_probability)} fit
                </span>
              ) : (
                <span className="pill pill-warn">
                  <AlertTriangle size={12} /> REVIEW FIRST · {pct(fitData.can_aces_help_probability)} fit
                </span>
              )}
              {fitServiceMeta && (
                <span className="pill pill-blue">
                  Best Offer: {fitServiceMeta.label} ({pct(fitData.service_line_confidence)})
                </span>
              )}
              <span className="mono muted" style={{ fontSize: 11 }}>
                {fitData.grounded ? 'Live Google Search Verified' : 'CRM Analysis'}
              </span>
            </div>

            <p style={{ margin: '4px 0 0', fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>
              {fitData.honest_assessment}
            </p>
            <p style={{ margin: '4px 0 10px', fontSize: 13, color: 'var(--muted)' }}>
              {fitData.company_summary}
            </p>

            <div className="fitcheck-grid">
              <div className="decision-subcard">
                <div className="decision-subcard-title">What {activeCompany.name} Needs</div>
                {fitData.what_they_need.length > 0 ? (
                  <ul className="fitcheck-list">
                    {fitData.what_they_need.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                    No verified data/eval need recorded.
                  </p>
                )}
                {fitData.citations.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {fitData.citations.map((c) => (
                      <a
                        key={c.url}
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="pill"
                        style={{ fontSize: 11, color: 'var(--blue)' }}
                      >
                        {c.title.slice(0, 42)} <ExternalLink size={10} />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <div className="decision-subcard">
                <div className="decision-subcard-title">
                  {fitData.verdict === 'skip' ? 'Why ACES Should Skip' : 'What ACES Can Offer'}
                </div>
                {fitData.verdict === 'skip' ? (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--danger)' }}>
                    {fitData.why_not_to_approach || 'No strong ACES fit found.'}
                  </p>
                ) : (
                  <>
                    {fitData.what_we_can_offer.length > 0 && (
                      <ul className="fitcheck-list">
                        {fitData.what_we_can_offer.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    )}
                    {fitData.recommended_pilot_offer && (
                      <div className="fitcheck-pilot-box">
                        <strong>Recommended Pilot:</strong> {fitData.recommended_pilot_offer}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {showFitHistory && intel?.fit_check_history && intel.fit_check_history.length > 0 && (
          <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="kicker">Previous Fit Check Snapshots</div>
            {intel.fit_check_history.map((h, i) => (
              <div
                key={`${h.saved_at}-${i}`}
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--line)',
                  background: '#fafbfe',
                  fontSize: 12.5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <strong>
                    {h.verdict.toUpperCase()} ({pct(h.probability)})
                  </strong>
                  <span className="mono muted" style={{ fontSize: 11 }}>
                    {formatDateTime(h.saved_at)}
                    {h.saved_by ? ` · ${h.saved_by}` : ''}
                  </span>
                </div>
                <div className="muted" style={{ marginTop: 2 }}>{h.honest_assessment}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Contacts, Emails, Forms & AI Contact Finder */}
      <section className="card" style={{ padding: 18 }}>
        <div style={{ marginBottom: 10 }}>
          <div className="kicker">VERIFIED CONTACTS, EMAILS &amp; OUTREACH METHODS</div>
          <h3 style={{ margin: '4px 0 0', fontSize: 16, color: 'var(--ink)' }}>
            How to Reach {activeCompany.name}
          </h3>
        </div>
        <ContactFinderPanel
          key={activeCompany.id}
          company={activeCompany}
          companyContacts={companyContacts}
          hasGeminiKey={hasGeminiKey}
          onCreateContact={onCreateContact}
          onUpdateContact={onUpdateContact}
          onUpdateCompany={onUpdateCompany}
          onSaveSearchResult={async (found) => {
            await onSaveCompanyIntel(activeCompany.id, { contact_search: found });
          }}
          onToast={onToast}
        />
        {intel?.contact_search?.data?.recommended_route && (
          <div
            className="muted"
            style={{
              marginTop: 10,
              fontSize: 12,
              padding: '8px 11px',
              borderRadius: 8,
              background: '#fafbfe',
              border: '1px solid var(--line)',
            }}
          >
            <strong>Saved AI Contact Route ({formatShortDate(intel.contact_search.saved_at)}):</strong>{' '}
            {intel.contact_search.data.recommended_route}
          </div>
        )}
      </section>

      {/* Interactive All-Tools Workbench (Pre-loads & Saves Every Tool to This Company Profile) */}
      <section className="card card-pad decision-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <div>
            <span className="kicker">
              <Wrench size={12} /> RESEARCH &amp; SALES TOOLS WORKBENCH
            </span>
            <h3 className="card-title" style={{ marginTop: 2 }}>
              Run, View &amp; Update Saved Tool Intel
            </h3>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {intel?.lead_score && (
              <span className="pill pill-ok" style={{ fontSize: 11 }}>
                Score saved {formatShortDate(intel.lead_score.saved_at)}
              </span>
            )}
            {intel?.deep_research && (
              <span className="pill pill-ok" style={{ fontSize: 11 }}>
                Dossier saved {formatShortDate(intel.deep_research.saved_at)}
              </span>
            )}
            {intel?.deal_coach_notes && intel.deal_coach_notes.length > 0 && (
              <span className="pill pill-blue" style={{ fontSize: 11 }}>
                {intel.deal_coach_notes.length} Coach Note(s)
              </span>
            )}
            {intel?.sequence && (
              <span className="pill pill-ok" style={{ fontSize: 11 }}>
                Sequence saved {formatShortDate(intel.sequence.saved_at)}
              </span>
            )}
          </div>
        </div>

        <div className="tools-dock-bar">
          <div className="tools-dock-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTool === 'scorer'}
              className={`tool-tab ${activeTool === 'scorer' ? 'active' : ''}`}
              onClick={() => setActiveTool('scorer')}
            >
              <Gauge size={12} /> Lead Scorer {intel?.lead_score ? '✓' : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTool === 'research'}
              className={`tool-tab ${activeTool === 'research' ? 'active' : ''}`}
              onClick={() => setActiveTool('research')}
            >
              <FileSearch size={12} /> Deep Research {intel?.deep_research ? '✓' : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTool === 'coach'}
              className={`tool-tab ${activeTool === 'coach' ? 'active' : ''}`}
              onClick={() => setActiveTool('coach')}
            >
              <MessageSquare size={12} /> Deal Coach{' '}
              {intel?.deal_coach_notes?.length ? `(${intel.deal_coach_notes.length})` : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTool === 'sequence'}
              className={`tool-tab ${activeTool === 'sequence' ? 'active' : ''}`}
              onClick={() => setActiveTool('sequence')}
            >
              <CalendarClock size={12} /> 4-Touch Sequence {intel?.sequence ? '✓' : ''}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTool === 'reply'}
              className={`tool-tab ${activeTool === 'reply' ? 'active' : ''}`}
              onClick={() => setActiveTool('reply')}
            >
              <MailCheck size={12} /> Reply Classifier{' '}
              {intel?.reply_analyses?.length ? `(${intel.reply_analyses.length})` : ''}
            </button>
          </div>
        </div>

        {activeTool === 'scorer' && (
          <LeadScorePanel
            key={`prof-score-${activeCompany.id}-${intel?.lead_score?.saved_at || 'none'}`}
            companyId={activeCompany.id}
            companyName={activeCompany.name}
            hasGeminiKey={hasGeminiKey}
            canEditCompany={canEditCompany}
            currentPriority={activeCompany.priority || ''}
            currentFitTier={activeCompany.fit_tier}
            currentServiceFit={activeCompany.service_fit}
            savedIntel={intel?.lead_score}
            onSaveIntel={async (score) => {
              await onSaveCompanyIntel(activeCompany.id, { lead_score: score });
              onToast(`Saved calibrated score to ${activeCompany.name}'s profile.`);
            }}
            onApplyRecommendation={async (patch, saveImmediately) => {
              if (saveImmediately) {
                await onUpdateCompany(activeCompany.id, patch);
                onToast(`Applied & saved qualification for ${activeCompany.name}.`);
              }
            }}
            onToast={onToast}
          />
        )}

        {activeTool === 'research' && (
          <DeepResearchTool
            key={`prof-dr-${activeCompany.id}-${intel?.deep_research?.saved_at || 'none'}`}
            companyId={activeCompany.id}
            companyName={activeCompany.name}
            hasGeminiKey={hasGeminiKey}
            canEditCompany={canEditCompany}
            savedDossier={intel?.deep_research}
            onSaveDossier={async ({ notesAppend, buyingSignal, report, agent, focusPrompt }) => {
              await onSaveCompanyIntel(activeCompany.id, {
                deep_research: {
                  report,
                  buying_signal_summary: buyingSignal,
                  agent,
                  focus_prompt: focusPrompt,
                },
                company_patch: {
                  notes: `${activeCompany.notes || ''}${notesAppend}`.trim(),
                  ...(buyingSignal ? { buying_signal: buyingSignal } : {}),
                },
              });
              onToast(`Saved Deep Research dossier to ${activeCompany.name}'s profile.`);
            }}
            onToast={onToast}
          />
        )}

        {activeTool === 'coach' && (
          <DealCoachTool
            key={`prof-coach-${activeCompany.id}`}
            companyId={activeCompany.id}
            companyName={activeCompany.name}
            hasGeminiKey={hasGeminiKey}
            onSaveNote={async (entry) => {
              await onSaveCompanyIntel(activeCompany.id, { deal_coach_entry: entry });
              onToast(`Saved Deal Coach note to ${activeCompany.name}'s profile.`);
            }}
          />
        )}

        {activeTool === 'sequence' && (
          <SequenceTool
            key={`prof-seq-${activeCompany.id}`}
            companyId={activeCompany.id}
            companyName={activeCompany.name}
            primaryEmail={primaryContact?.email || ''}
            defaultServiceLine={activeCompany.service_fit[0] || 'annotation_data'}
            opportunity={companyOpps[0]}
            hasGeminiKey={hasGeminiKey}
            savedSequence={intel?.sequence}
            onSaveSequence={async (seq) => {
              await onSaveCompanyIntel(activeCompany.id, { sequence: seq });
            }}
            onScheduleNextTouch={async (oppId, patch) => {
              await onUpdateOpportunity(oppId, patch);
            }}
            onToast={onToast}
          />
        )}

        {activeTool === 'reply' && (
          <ReplyClassifierTool
            key={`prof-reply-${activeCompany.id}`}
            companies={companies}
            contacts={contacts}
            opportunities={opportunities}
            outreachLogs={outreachLogs}
            fixedCompanyId={activeCompany.id}
            hasGeminiKey={hasGeminiKey}
            onSaveAnalysis={async ({ companyId: cid, replyExcerpt, result }) => {
              await onSaveCompanyIntel(cid, {
                reply_analysis_entry: { reply_excerpt: replyExcerpt, result },
              });
            }}
            onApplyClassification={async ({
              latestOutreachLogId,
              opportunityId,
              replyStatus,
              recommendedStage,
              nextAction,
              nextActionDate,
              outcome,
            }) => {
              if (latestOutreachLogId) {
                await onUpdateOutreach(latestOutreachLogId, {
                  replied: replyStatus !== 'no_response' && replyStatus !== 'awaiting',
                  reply_status: replyStatus,
                  outcome,
                });
              }
              if (opportunityId) {
                await onUpdateOpportunity(opportunityId, {
                  stage: recommendedStage,
                  next_action: nextAction,
                  next_action_date: nextActionDate,
                });
              }
              onToast(`Applied classification to ${activeCompany.name}.`);
            }}
            onOpenComposerWithDraft={(cid, oid, draft) => onOpenComposer(cid, oid, draft)}
            onToast={onToast}
          />
        )}
      </section>

      {/* Saved Deal Coach Notes & Reply Analyses Archive */}
      {((intel?.deal_coach_notes && intel.deal_coach_notes.length > 0) ||
        (intel?.reply_analyses && intel.reply_analyses.length > 0)) && (
        <div className="profile-two-col">
          {intel?.deal_coach_notes && intel.deal_coach_notes.length > 0 && (
            <section className="card" style={{ padding: 18 }}>
              <div className="kicker">
                <MessageSquare size={12} /> SAVED DEAL COACH NOTES ({intel.deal_coach_notes.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
                {intel.deal_coach_notes.map((note) => (
                  <div
                    key={note.id}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: '1px solid var(--line)',
                      background: '#fafbfe',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                      <strong style={{ fontSize: 13, color: 'var(--ink)' }}>{note.prompt}</strong>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: 'var(--danger)', padding: 4 }}
                        onClick={() =>
                          onSaveCompanyIntel(activeCompany.id, { delete_deal_coach_id: note.id })
                        }
                        title="Remove saved note"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div className="mono muted" style={{ fontSize: 11, margin: '3px 0 8px' }}>
                      Saved {formatDateTime(note.saved_at)}
                      {note.saved_by ? ` by ${note.saved_by}` : ''}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.55 }}>
                      {note.response}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {intel?.reply_analyses && intel.reply_analyses.length > 0 && (
            <section className="card" style={{ padding: 18 }}>
              <div className="kicker">
                <MailCheck size={12} /> SAVED REPLY CLASSIFICATIONS ({intel.reply_analyses.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
                {intel.reply_analyses.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: '1px solid var(--line)',
                      background: '#fafbfe',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                      <span className="pill pill-blue" style={{ fontSize: 11 }}>
                        {item.result.reply_status} ({pct(item.result.reply_status_confidence)})
                      </span>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <span className="mono muted" style={{ fontSize: 11 }}>
                          {formatDateTime(item.saved_at)}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ color: 'var(--danger)', padding: 4 }}
                          onClick={() =>
                            onSaveCompanyIntel(activeCompany.id, {
                              delete_reply_analysis_id: item.id,
                            })
                          }
                          title="Remove saved analysis"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    <p style={{ margin: '6px 0 4px', fontSize: 12.5, fontWeight: 600, color: 'var(--ink)' }}>
                      {item.result.summary}
                    </p>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Next step: {item.result.suggested_next_action}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Source Evidence, Opportunities & Outreach History Summary */}
      <div className="profile-two-col">
        <section className="card" style={{ padding: 18 }}>
          <div className="kicker">
            <FileText size={12} /> COMPANY BRIEF &amp; SOURCE EVIDENCE
          </div>
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {activeCompany.buying_signal && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>
                  Buying Signal / Need
                </div>
                <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 2 }}>
                  {activeCompany.buying_signal}
                </div>
              </div>
            )}
            {activeCompany.proposed_pitch && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>
                  Proposed ACES Pitch
                </div>
                <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 2 }}>
                  {activeCompany.proposed_pitch}
                </div>
              </div>
            )}
            {(activeCompany.source_url || activeCompany.source_post_title || activeCompany.source_post_excerpt) && (
              <SourceEvidenceBox
                sourceUrl={activeCompany.source_url || activeCompany.website}
                postTitle={activeCompany.source_post_title}
                postExcerpt={activeCompany.source_post_excerpt || activeCompany.buying_signal}
                postedAt={activeCompany.source_posted_at}
                dateFound={activeCompany.date_found}
              />
            )}
            {activeCompany.notes && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>
                  Internal Notes
                </div>
                <pre
                  style={{
                    margin: '4px 0 0',
                    padding: 10,
                    borderRadius: 8,
                    background: '#fafbfe',
                    border: '1px solid var(--line)',
                    whiteSpace: 'pre-wrap',
                    fontFamily: 'inherit',
                    fontSize: 12.5,
                    maxHeight: 240,
                    overflowY: 'auto',
                  }}
                >
                  {activeCompany.notes}
                </pre>
              </div>
            )}
          </div>
        </section>

        <section className="card" style={{ padding: 18 }}>
          <div className="kicker">
            <Sparkles size={12} /> OPPORTUNITIES ({companyOpps.length}) &amp; OUTREACH ({companyLogs.length})
          </div>
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {companyOpps.map((o) => (
              <div
                key={o.id}
                style={{
                  padding: '9px 11px',
                  borderRadius: 8,
                  border: '1px solid var(--line)',
                  background: 'var(--blue-tint)',
                  fontSize: 12.5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{o.title}</strong>
                  <span className="pill pill-blue" style={{ fontSize: 10.5 }}>
                    {STAGE_LABEL_MAP[o.stage]}
                  </span>
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Est. {formatCurrency(o.estimated_value)} · Next: {o.next_action || '—'}
                </div>
              </div>
            ))}
            {companyLogs.slice(0, 6).map((l) => (
              <div
                key={l.id}
                style={{
                  padding: '9px 11px',
                  borderRadius: 8,
                  border: '1px solid var(--line)',
                  background: '#fafbfe',
                  fontSize: 12.5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                  <strong>
                    {CHANNEL_LABEL_MAP[l.channel]} · {l.subject || l.pitch_summary}
                  </strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="mono muted" style={{ fontSize: 11 }}>
                      {formatShortDate(l.sent_at)}
                    </span>
                    {onDeleteOutreach &&
                      (currentUser.role === 'admin' ||
                        currentUser.role === 'manager' ||
                        !l.logged_by ||
                        l.logged_by === currentUser.id) && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '2px 5px', minHeight: 22, color: 'var(--danger)' }}
                          title="Delete this outreach log"
                          onClick={() => {
                            if (
                              window.confirm(
                                `Delete this ${CHANNEL_LABEL_MAP[l.channel]} outreach log for ${activeCompany.name}?`
                              )
                            ) {
                              void onDeleteOutreach(l.id);
                            }
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                  </div>
                </div>
                <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                  Status: {l.reply_status}
                  {l.outcome ? ` · ${l.outcome}` : ''}
                </div>
              </div>
            ))}
            {companyOpps.length === 0 && companyLogs.length === 0 && (
              <div className="muted" style={{ fontSize: 12.5 }}>
                No opportunities or outreach logged for {activeCompany.name} yet.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
