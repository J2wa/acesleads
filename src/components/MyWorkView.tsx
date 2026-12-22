'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Mail,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import MyWorkFitCheckCard from './MyWorkFitCheckCard';
import {
  ACTIVE_STAGES,
  addDaysIsoDate,
  buildAcesMailComposeUrl,
  daysBetween,
  formatCurrency,
  formatShortDate,
  isDueToday,
  isOverdue,
  isPaused,
  SERVICE_LINE_MAP,
  STAGE_LABEL_MAP,
  todayIsoDate,
} from '@/lib/constants';
import { extractCompanyReachOptions } from '@/lib/contact-utils';
import {
  copyRichEmailToClipboard,
  extractFooterSenderFromBody,
  formatEmailBody,
  getEmailLogoUrl,
} from '@/lib/email-format';
import {
  loadFollowUpSequences,
  markSequenceTouchSent,
  subscribeFollowUpSequences,
} from '@/lib/sequence-store';
import type {
  Company,
  CompanyDrawerToolTab,
  CompanyIntelProfile,
  CompanyOfferFitCheck,
  Contact,
  FollowUpSequence,
  Opportunity,
  TeamMember,
} from '@/lib/types';

interface MyWorkViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  companyIntel: Record<string, CompanyIntelProfile>;
  staleStageDays: number;
  hasGeminiKey: boolean;
  onOpenCompany: (companyId: string, toolTab?: CompanyDrawerToolTab) => void;
  onOpenCompanyProfile: (companyId: string) => void;
  onOpenComposer: (companyId: string, opportunityId?: string) => void;
  onUpdateCompany: (id: string, patch: Partial<Company>) => Promise<void>;
  onSaveCompanyIntel: (
    companyId: string,
    payload: {
      fit_check?: CompanyOfferFitCheck | null;
      deep_research?: {
        report: string;
        buying_signal_summary?: string;
        agent?: string;
      } | null;
      company_patch?: Partial<Company>;
    }
  ) => Promise<void>;
  onUpdateOpportunity: (id: string, patch: Partial<Opportunity>) => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

export default function MyWorkView({
  currentUser,
  team,
  companies,
  contacts,
  opportunities,
  companyIntel,
  staleStageDays,
  hasGeminiKey,
  onOpenCompany,
  onOpenCompanyProfile,
  onOpenComposer,
  onSaveCompanyIntel,
  onUpdateOpportunity,
  onToast,
}: MyWorkViewProps) {
  const [sequences, setSequences] = useState<FollowUpSequence[]>([]);
  const [fitChecksByCompany, setFitChecksByCompany] = useState<
    Record<string, CompanyOfferFitCheck>
  >({});
  const [openFitOppId, setOpenFitOppId] = useState<string | null>(null);
  const [checkingOppId, setCheckingOppId] = useState<string | null>(null);
  useEffect(() => {
    const sync = () => setSequences(loadFollowUpSequences());
    sync();
    return subscribeFollowUpSequences(sync);
  }, []);
  const canViewOthers = currentUser.role === 'admin' || currentUser.role === 'manager';
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>(currentUser.id);
  const [editingNextId, setEditingNextId] = useState<string | null>(null);
  const [nextActionText, setNextActionText] = useState('');
  const [nextActionDate, setNextActionDate] = useState(addDaysIsoDate(3));
  const [snoozingId, setSnoozingId] = useState<string | null>(null);
  const [snoozeDate, setSnoozeDate] = useState(addDaysIsoDate(5));
  const [busyId, setBusyId] = useState<string | null>(null);

  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);

  const ownerOpps = useMemo(() => {
    return opportunities.filter(
      (o) =>
        ACTIVE_STAGES.includes(o.stage) &&
        (selectedOwnerId === 'all' ? true : o.owner_id === selectedOwnerId)
    );
  }, [opportunities, selectedOwnerId]);

  const overdue = useMemo(
    () =>
      ownerOpps
        .filter((o) => isOverdue(o.next_action_date, o.paused_until))
        .sort((a, b) => (a.next_action_date || '').localeCompare(b.next_action_date || '')),
    [ownerOpps]
  );

  const dueToday = useMemo(
    () => ownerOpps.filter((o) => isDueToday(o.next_action_date, o.paused_until)),
    [ownerOpps]
  );

  const missingNext = useMemo(
    () =>
      ownerOpps.filter(
        (o) => !isPaused(o.paused_until) && (!o.next_action?.trim() || !o.next_action_date)
      ),
    [ownerOpps]
  );

  const newAssignments = useMemo(
    () =>
      ownerOpps.filter(
        (o) =>
          o.stage === 'new' &&
          !isPaused(o.paused_until) &&
          !isOverdue(o.next_action_date, o.paused_until) &&
          !isDueToday(o.next_action_date, o.paused_until) &&
          Boolean(o.next_action?.trim() && o.next_action_date)
      ),
    [ownerOpps]
  );

  const upcoming = useMemo(
    () =>
      ownerOpps
        .filter(
          (o) =>
            !isPaused(o.paused_until) &&
            o.stage !== 'new' &&
            Boolean(o.next_action_date) &&
            (o.next_action_date || '') > todayIsoDate()
        )
        .sort((a, b) => (a.next_action_date || '').localeCompare(b.next_action_date || '')),
    [ownerOpps]
  );

  const paused = useMemo(() => ownerOpps.filter((o) => isPaused(o.paused_until)), [ownerOpps]);

  async function saveNextAction(oppId: string) {
    if (!nextActionText.trim() || !nextActionDate) return;
    setBusyId(oppId);
    try {
      await onUpdateOpportunity(oppId, {
        next_action: nextActionText.trim(),
        next_action_date: nextActionDate,
        paused_until: null,
      });
      setEditingNextId(null);
    } finally {
      setBusyId(null);
    }
  }

  async function saveSnooze(oppId: string) {
    if (!snoozeDate) return;
    setBusyId(oppId);
    try {
      await onUpdateOpportunity(oppId, {
        paused_until: snoozeDate,
        next_action_date: snoozeDate,
      });
      setSnoozingId(null);
    } finally {
      setBusyId(null);
    }
  }

  async function resumeLead(oppId: string) {
    setBusyId(oppId);
    try {
      await onUpdateOpportunity(oppId, {
        paused_until: null,
        next_action_date: todayIsoDate(),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRunFitCheck(opp: Opportunity, forceRefresh = false) {
    const existing =
      fitChecksByCompany[opp.company_id] || companyIntel[opp.company_id]?.fit_check?.data;
    if (existing && !forceRefresh) {
      setOpenFitOppId((cur) => (cur === opp.id ? null : opp.id));
      return;
    }
    if (!hasGeminiKey) {
      onToast?.('Add a Gemini API key in Team & Settings to run Fit Check.', true);
      return;
    }
    setCheckingOppId(opp.id);
    setOpenFitOppId(opp.id);
    try {
      const res = await fetch('/api/ai/fit-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company_id: opp.company_id }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        fitCheck?: CompanyOfferFitCheck;
        error?: string;
      };
      if (!res.ok || !json.fitCheck) {
        throw new Error(json.error || `Fit Check failed (HTTP ${res.status}).`);
      }
      setFitChecksByCompany((prev) => ({ ...prev, [opp.company_id]: json.fitCheck! }));
      await onSaveCompanyIntel(opp.company_id, { fit_check: json.fitCheck }).catch(() => {});
      const coName = companyMap.get(opp.company_id)?.name || 'company';
      const pctStr = `${Math.round(json.fitCheck.can_aces_help_probability * 100)}%`;
      onToast?.(
        json.fitCheck.verdict === 'skip'
          ? `Fit Check saved: SKIP ${coName} (${pctStr} fit — no strong ACES offer)`
          : json.fitCheck.verdict === 'approach'
            ? `Fit Check saved: GO on ${coName} (${pctStr} fit)`
            : `Fit Check saved: Review ${coName} (${pctStr} fit)`
      );
    } catch (err) {
      setOpenFitOppId((cur) => (cur === opp.id ? null : cur));
      onToast?.(
        err instanceof Error ? err.message : 'Could not run Fit Check & Offer Research.',
        true
      );
    } finally {
      setCheckingOppId(null);
    }
  }

  function renderOppRow(opp: Opportunity, tone: 'danger' | 'blue' | 'warn' | 'muted' = 'blue') {
    const company = companyMap.get(opp.company_id);
    const companyContacts = contacts.filter((c) => c.company_id === opp.company_id);
    const reach = extractCompanyReachOptions(company, companyContacts);
    const staleDays = daysBetween(opp.stage_entered_at);
    const isEditing = editingNextId === opp.id;
    const isSnoozing = snoozingId === opp.id;
    const savedFitMeta = companyIntel[opp.company_id]?.fit_check || null;
    const fitCheck = fitChecksByCompany[opp.company_id] || savedFitMeta?.data;
    const isCheckingFit = checkingOppId === opp.id;
    const isFitOpen = openFitOppId === opp.id && Boolean(fitCheck);

    return (
      <div
        key={opp.id}
        style={{
          padding: '14px 18px',
          borderBottom: '1px solid var(--line)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: 240, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
              <button
                type="button"
                onClick={() => onOpenCompany(opp.company_id)}
                style={{
                  border: 0,
                  background: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  fontFamily: 'var(--mono)',
                  fontSize: 11.5,
                  color: 'var(--blue)',
                  fontWeight: 600,
                }}
              >
                {company?.name || 'Unknown Company'}
              </button>
              <span className="pill">{STAGE_LABEL_MAP[opp.stage]}</span>
              <span className="pill pill-blue">
                {SERVICE_LINE_MAP[opp.service_line]?.shortLabel}
              </span>
              {fitCheck && (
                <button
                  type="button"
                  onClick={() => setOpenFitOppId((cur) => (cur === opp.id ? null : opp.id))}
                  className={`pill ${
                    fitCheck.verdict === 'approach'
                      ? 'pill-ok'
                      : fitCheck.verdict === 'skip'
                        ? 'pill-danger'
                        : 'pill-warn'
                  }`}
                  style={{ cursor: 'pointer', border: 0 }}
                  title="Click to toggle Fit Check & Offer Research card"
                >
                  {fitCheck.verdict === 'approach' ? (
                    <ShieldCheck size={11} />
                  ) : fitCheck.verdict === 'skip' ? (
                    <Ban size={11} />
                  ) : (
                    <AlertTriangle size={11} />
                  )}{' '}
                  {fitCheck.verdict === 'approach'
                    ? 'Go'
                    : fitCheck.verdict === 'skip'
                      ? 'Skip · No Fit'
                      : 'Review'}{' '}
                  ({Math.round(fitCheck.can_aces_help_probability * 100)}%)
                  {savedFitMeta?.saved_at ? ` · ${formatShortDate(savedFitMeta.saved_at)}` : ''}
                </button>
              )}
              {staleDays >= staleStageDays && (
                <span className="pill pill-warn">{staleDays}d in stage</span>
              )}
              <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                {formatCurrency(opp.estimated_value)}
              </span>
            </div>

            <div
              onClick={() => onOpenCompany(opp.company_id)}
              style={{
                fontWeight: 700,
                fontSize: 14.5,
                color: 'var(--ink)',
                cursor: 'pointer',
                marginBottom: 4,
              }}
            >
              {opp.title}
            </div>

            <div style={{ fontSize: 13, color: tone === 'danger' ? 'var(--danger)' : 'var(--ink-2)' }}>
              <strong>Next step:</strong>{' '}
              {opp.next_action ? (
                <>
                  {opp.next_action}{' '}
                  <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                    ({opp.paused_until && isPaused(opp.paused_until)
                      ? `Paused until ${formatShortDate(opp.paused_until)}`
                      : `Due ${formatShortDate(opp.next_action_date)}`})
                  </span>
                </>
              ) : (
                <span style={{ color: 'var(--warn)', fontWeight: 600 }}>
                  Missing next action — schedule a dated next step now
                </span>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                flexWrap: 'wrap',
                marginTop: 6,
              }}
            >
              {reach.contactEmails.slice(0, 2).map((em) => (
                <a
                  key={em.email}
                  href={buildAcesMailComposeUrl({ to: em.email })}
                  target="_blank"
                  rel="noreferrer"
                  className="reach-chip reach-chip-link"
                  style={{ fontSize: 11.5, padding: '2px 8px' }}
                  title={`Email ${em.name} (${em.email})`}
                >
                  <Mail size={11} />
                  <span className="mono">{em.email}</span>
                </a>
              ))}
              {reach.contactForms.slice(0, 2).map((form) => (
                <a
                  key={form.url}
                  href={form.url}
                  target="_blank"
                  rel="noreferrer"
                  className="reach-chip reach-chip-form"
                  style={{ fontSize: 11.5, padding: '2px 8px' }}
                  title={`Open ${form.url}`}
                >
                  <Globe size={11} />
                  <span>{form.label}</span>
                  <ExternalLink size={10} />
                </a>
              ))}
              {!reach.hasEmailOrForm && (
                <button
                  type="button"
                  onClick={() => onOpenComposer(opp.company_id, opp.id)}
                  className="pill pill-warn"
                  style={{ cursor: 'pointer', border: 0, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  title="No contact email or form saved yet — click to open Outreach Composer and run AI Contact Search"
                >
                  <Search size={10} /> No email / form yet · Find with AI
                </button>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${
                fitCheck?.verdict === 'skip'
                  ? 'btn-danger'
                  : fitCheck?.verdict === 'approach'
                    ? 'btn-ok'
                    : 'btn-secondary'
              }`}
              disabled={!hasGeminiKey || isCheckingFit}
              onClick={() => handleRunFitCheck(opp)}
              title="Tool: Live Google Search + calibrated Go/Skip check on what this company needs and what ACES can offer"
            >
              {isCheckingFit ? (
                <>
                  <RefreshCw size={13} className="spin" /> Checking Fit…
                </>
              ) : (
                <>
                  <Sparkles size={13} /> {fitCheck ? (isFitOpen ? 'Hide Fit Check' : 'View Fit Check') : 'Tool: Fit Check'}
                </>
              )}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onOpenComposer(opp.company_id, opp.id)}
              title={
                companyIntel?.[opp.company_id]?.outreach_draft
                  ? `Resume autosaved draft: "${companyIntel[opp.company_id].outreach_draft!.subject || 'Untitled draft'}"`
                  : 'Open Gemini AI Outreach Composer'
              }
            >
              <Send size={13} />{' '}
              {companyIntel?.[opp.company_id]?.outreach_draft
                ? 'Resume Saved Draft'
                : 'Outreach / AI Draft'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setSnoozingId(null);
                setEditingNextId(isEditing ? null : opp.id);
                setNextActionText(opp.next_action || 'Follow up on proposal');
                setNextActionDate(addDaysIsoDate(3));
              }}
            >
              <CheckCircle2 size={13} /> {opp.next_action ? 'Update Next' : 'Set Next Step'}
            </button>
            {isPaused(opp.paused_until) ? (
              <button
                type="button"
                className="btn btn-ok btn-sm"
                disabled={busyId === opp.id}
                onClick={() => resumeLead(opp.id)}
              >
                <PlayCircle size={13} /> Resume
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setEditingNextId(null);
                  setSnoozingId(isSnoozing ? null : opp.id);
                  setSnoozeDate(addDaysIsoDate(7));
                }}
              >
                <PauseCircle size={13} /> Pause
              </button>
            )}
          </div>
        </div>

        {isFitOpen && fitCheck && company && (
          <MyWorkFitCheckCard
            companyId={company.id}
            companyName={company.name}
            opportunityId={opp.id}
            fitCheck={fitCheck}
            savedAt={savedFitMeta?.saved_at}
            savedBy={savedFitMeta?.saved_by}
            updatingFitCheck={isCheckingFit}
            hasGeminiKey={hasGeminiKey}
            onRerunFitCheck={() => handleRunFitCheck(opp, true)}
            onOpenProfile={() => onOpenCompanyProfile(company.id)}
            onSaveIntel={async (patch) => {
              await onSaveCompanyIntel(company.id, {
                fit_check: patch.fit_check,
                company_patch: {
                  buying_signal: patch.buying_signal,
                  ...(patch.proposed_pitch ? { proposed_pitch: patch.proposed_pitch } : {}),
                  ...(patch.service_fit ? { service_fit: patch.service_fit } : {}),
                },
              });
            }}
            onSaveAndDraft={async (patch) => {
              await onSaveCompanyIntel(company.id, {
                fit_check: patch.fit_check,
                company_patch: {
                  buying_signal: patch.buying_signal,
                  ...(patch.proposed_pitch ? { proposed_pitch: patch.proposed_pitch } : {}),
                  ...(patch.service_line ? { service_fit: [patch.service_line] } : {}),
                },
              });
              onOpenComposer(company.id, opp.id);
            }}
            onSaveDeepDossier={async ({ notesAppend, buyingSignal, report, agent }) => {
              const updatedNotes = `${company.notes || ''}${notesAppend}`.trim();
              await onSaveCompanyIntel(company.id, {
                deep_research: {
                  report,
                  buying_signal_summary: buyingSignal,
                  agent,
                },
                company_patch: {
                  notes: updatedNotes,
                  ...(buyingSignal ? { buying_signal: buyingSignal } : {}),
                },
              });
            }}
            onMarkLostNoFit={async (reason) => {
              await onUpdateOpportunity(opp.id, {
                stage: 'lost',
                lost_reason: reason,
                paused_until: null,
              });
              setOpenFitOppId(null);
              onToast?.(`Marked ${company.name} Lost (No ACES Fit) and removed from My Work.`);
            }}
            onPause30Days={async () => {
              const until = addDaysIsoDate(30);
              await onUpdateOpportunity(opp.id, {
                paused_until: until,
                next_action_date: until,
              });
              setOpenFitOppId(null);
              onToast?.(`Paused ${company.name} for 30 days (until ${formatShortDate(until)}).`);
            }}
            onClose={() => setOpenFitOppId(null)}
            onToast={onToast}
          />
        )}

        {isEditing && (
          <div
            style={{
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
              alignItems: 'center',
              padding: 12,
              borderRadius: 10,
              background: 'var(--blue-tint)',
              border: '1px solid var(--line-2)',
            }}
          >
            <input
              className="input"
              style={{ flex: 1, minWidth: 220 }}
              placeholder="Next concrete action (e.g. Send 50-sample pilot SOW)"
              value={nextActionText}
              onChange={(e) => setNextActionText(e.target.value)}
            />
            <input
              type="date"
              className="input"
              style={{ width: 165 }}
              value={nextActionDate}
              onChange={(e) => setNextActionDate(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busyId === opp.id}
              onClick={() => saveNextAction(opp.id)}
            >
              Save Next Action
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setEditingNextId(null)}
            >
              Cancel
            </button>
          </div>
        )}

        {isSnoozing && (
          <div
            style={{
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
              alignItems: 'center',
              padding: 12,
              borderRadius: 10,
              background: 'var(--paper)',
              border: '1px solid var(--line-2)',
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 600 }}>Pause lead until:</span>
            <input
              type="date"
              className="input"
              style={{ width: 165 }}
              min={addDaysIsoDate(1)}
              value={snoozeDate}
              onChange={(e) => setSnoozeDate(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busyId === opp.id}
              onClick={() => saveSnooze(opp.id)}
            >
              Confirm Pause
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSnoozingId(null)}
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
          marginBottom: 18,
        }}
      >
        <div>
          <p className="kicker">
            <span className="kicker-muted">01 /</span> DAILY FOLLOW-UP QUEUE
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            What needs to happen <span className="serif">today.</span>
          </h2>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14 }}>
            Every active opportunity requires an owner and a dated next action. Clear overdue items
            first, then work today&apos;s follow-ups.
          </p>
        </div>

        {canViewOthers && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label htmlFor="mywork-owner-select" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
              Viewing queue for:
            </label>
            <select
              id="mywork-owner-select"
              className="select"
              style={{ width: 220 }}
              value={selectedOwnerId}
              onChange={(e) => setSelectedOwnerId(e.target.value)}
            >
              <option value={currentUser.id}>My Work ({currentUser.full_name})</option>
              <option value="all">All Team Active Queue</option>
              {team
                .filter((m) => m.id !== currentUser.id && m.active)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({m.role})
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>

      {/* Tool: Active Multi-Touch Follow-Up Sequences */}
      {(() => {
        const activeSequences = sequences.filter((seq) => seq.touches.some((t) => !t.sent_at));
        if (activeSequences.length === 0) return null;
        return (
          <section className="card decision-panel" style={{ marginBottom: 18 }}>
            <div className="card-head">
              <div>
                <span className="kicker">
                  <CalendarClock size={12} /> SALES TOOL · MULTI-TOUCH FOLLOW-UP SEQUENCES
                </span>
                <h3 className="card-title" style={{ marginTop: 2 }}>
                  Next Scheduled Cadence Touches ({activeSequences.length})
                </h3>
              </div>
              <span className="pill pill-blue">Day 1 → 3 → 7 → 14</span>
            </div>
            <div>
              {activeSequences.map((seq) => {
                const nextTouch = seq.touches.find((t) => !t.sent_at);
                if (!nextTouch) return null;
                const sentCount = seq.touches.filter((t) => Boolean(t.sent_at)).length;
                return (
                  <div
                    key={seq.id}
                    style={{
                      padding: '12px 18px',
                      borderBottom: '1px solid var(--line)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 240, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => onOpenCompany(seq.company_id, 'sequence')}
                          style={{
                            border: 0,
                            background: 'none',
                            padding: 0,
                            fontWeight: 800,
                            color: 'var(--ink)',
                            cursor: 'pointer',
                          }}
                        >
                          {seq.company_name}
                        </button>
                        <span className="pill pill-blue mono">
                          Touch {nextTouch.step}/{seq.touches.length} · Day {nextTouch.day_offset}
                        </span>
                        <span className="pill">{sentCount} sent</span>
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginTop: 3 }}>
                        <strong>{nextTouch.label}:</strong> {nextTouch.subject}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={async () => {
                          const sender = extractFooterSenderFromBody(nextTouch.body);
                          const formatted = formatEmailBody(nextTouch.body, {
                            companyName: seq.company_name,
                            channel: 'email',
                            senderName: sender.senderName,
                            senderTitle: sender.senderTitle,
                            includeFooter: true,
                          });
                          try {
                            await copyRichEmailToClipboard({
                              plainBody: formatted,
                              senderName: sender.senderName,
                              senderTitle: sender.senderTitle,
                              logoUrl: getEmailLogoUrl(),
                              includeLogoFooter: true,
                            });
                          } catch {
                            // Proceed to open ACES Mail compose URL
                          }
                          const url = buildAcesMailComposeUrl({
                            to: seq.contact_email,
                            subject: nextTouch.subject,
                            body: formatted,
                          });
                          window.open(url, '_blank', 'noopener,noreferrer');
                        }}
                      >
                        <ExternalLink size={12} /> Open in ACES Mail
                      </button>
                      <button
                        type="button"
                        className="btn btn-ok btn-sm"
                        onClick={async () => {
                          const updated = markSequenceTouchSent(seq.company_id, nextTouch.step);
                          const upcoming = updated?.touches.find((t) => !t.sent_at);
                          if (seq.opportunity_id) {
                            await onUpdateOpportunity(
                              seq.opportunity_id,
                              upcoming
                                ? {
                                    next_action: `Sequence Touch ${upcoming.step}/4 (${upcoming.label}): ${upcoming.subject}`,
                                    next_action_date: addDaysIsoDate(
                                      Math.max(1, upcoming.day_offset - nextTouch.day_offset)
                                    ),
                                  }
                                : {
                                    next_action: '4-touch sequence completed — review next step',
                                    next_action_date: addDaysIsoDate(7),
                                  }
                            );
                          }
                          onToast?.(
                            upcoming
                              ? `Touch ${nextTouch.step} marked sent · Next: ${upcoming.label}`
                              : `All 4 touches completed for ${seq.company_name}!`
                          );
                        }}
                      >
                        <CheckCircle2 size={12} /> Mark Sent
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}

      {/* Summary Strip */}
      <div className="kpi-grid-4">
        <div className="kpi-card">
          <div className="kpi-label">Overdue Actions</div>
          <div className="kpi-value" style={{ color: overdue.length > 0 ? 'var(--danger)' : 'var(--ok)' }}>
            {overdue.length}
          </div>
          <div className="kpi-sub">Needs immediate follow-up</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Due Today</div>
          <div className="kpi-value" style={{ color: 'var(--blue)' }}>
            {dueToday.length}
          </div>
          <div className="kpi-sub">Scheduled for {formatShortDate(todayIsoDate())}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Missing Next Action</div>
          <div className="kpi-value" style={{ color: missingNext.length > 0 ? 'var(--warn)' : 'var(--ok)' }}>
            {missingNext.length}
          </div>
          <div className="kpi-sub">Active opps requiring a date</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Paused / Snoozed</div>
          <div className="kpi-value">{paused.length}</div>
          <div className="kpi-sub">Deferred to a future date</div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* Overdue */}
        {overdue.length > 0 && (
          <section className="card">
            <div className="card-head" style={{ background: 'var(--danger-bg)' }}>
              <h3 className="card-title" style={{ color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={16} /> Overdue Follow-Ups ({overdue.length})
              </h3>
              <span className="pill pill-danger">Priority 1</span>
            </div>
            <div>{overdue.map((o) => renderOppRow(o, 'danger'))}</div>
          </section>
        )}

        {/* Due Today */}
        <section className="card">
          <div className="card-head">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CalendarClock size={16} style={{ color: 'var(--blue)' }} /> Due Today ({dueToday.length})
            </h3>
            <span className="pill pill-blue">{formatShortDate(todayIsoDate())}</span>
          </div>
          {dueToday.length === 0 ? (
            <div style={{ padding: '20px 22px', color: 'var(--muted)', fontSize: 13.5 }}>
              No follow-ups due today. Great pace — review new assignments or upcoming outreach below.
            </div>
          ) : (
            <div>{dueToday.map((o) => renderOppRow(o, 'blue'))}</div>
          )}
        </section>

        {/* Missing Next Step */}
        {missingNext.length > 0 && (
          <section className="card">
            <div className="card-head" style={{ background: 'var(--warn-bg)' }}>
              <h3 className="card-title" style={{ color: 'var(--warn)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={16} /> Missing Dated Next Action ({missingNext.length})
              </h3>
              <span className="pill pill-warn">Action required</span>
            </div>
            <div>{missingNext.map((o) => renderOppRow(o, 'warn'))}</div>
          </section>
        )}

        {/* New Assignments */}
        <section className="card">
          <div className="card-head">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={16} style={{ color: 'var(--blue)' }} /> New Assignments ({newAssignments.length})
            </h3>
          </div>
          {newAssignments.length === 0 ? (
            <div style={{ padding: '18px 22px', color: 'var(--muted)', fontSize: 13.5 }}>
              All newly assigned leads are already in motion.
            </div>
          ) : (
            <div>{newAssignments.map((o) => renderOppRow(o, 'blue'))}</div>
          )}
        </section>

        {/* Upcoming & Paused */}
        <div className="split-2">
          <section className="card">
            <div className="card-head">
              <h3 className="card-title">Upcoming Follow-Ups ({upcoming.length})</h3>
            </div>
            {upcoming.length === 0 ? (
              <div style={{ padding: '18px 20px', color: 'var(--muted)', fontSize: 13.5 }}>
                No future follow-ups scheduled yet.
              </div>
            ) : (
              <div>{upcoming.map((o) => renderOppRow(o, 'muted'))}</div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h3 className="card-title">Paused Leads ({paused.length})</h3>
            </div>
            {paused.length === 0 ? (
              <div style={{ padding: '18px 20px', color: 'var(--muted)', fontSize: 13.5 }}>
                No paused leads right now.
              </div>
            ) : (
              <div>{paused.map((o) => renderOppRow(o, 'muted'))}</div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
