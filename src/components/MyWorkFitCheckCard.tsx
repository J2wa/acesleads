'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  PauseCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { SERVICE_LINE_MAP } from '@/lib/constants';
import type {
  CompanyOfferFitCheck,
  DeepResearchPollResult,
  ServiceLine,
} from '@/lib/types';

interface MyWorkFitCheckCardProps {
  companyId: string;
  companyName: string;
  opportunityId: string;
  fitCheck: CompanyOfferFitCheck;
  savedAt?: string;
  savedBy?: string;
  updatingFitCheck?: boolean;
  hasGeminiKey: boolean;
  onRerunFitCheck?: () => Promise<void>;
  onOpenProfile?: () => void;
  onSaveIntel: (patch: {
    buying_signal: string;
    proposed_pitch?: string;
    service_fit?: ServiceLine[];
    fit_check: CompanyOfferFitCheck;
  }) => Promise<void>;
  onSaveAndDraft: (patch: {
    buying_signal: string;
    proposed_pitch: string;
    service_line?: ServiceLine;
    fit_check: CompanyOfferFitCheck;
  }) => Promise<void>;
  onSaveDeepDossier: (patch: {
    notesAppend: string;
    buyingSignal?: string;
    report: string;
    agent?: string;
  }) => Promise<void>;
  onMarkLostNoFit: (reason: string) => Promise<void>;
  onPause30Days: () => Promise<void>;
  onClose: () => void;
  onToast?: (msg: string, isError?: boolean) => void;
}

function pct(v: number): string {
  return `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
}

export default function MyWorkFitCheckCard({
  companyId,
  companyName,
  fitCheck,
  savedAt,
  savedBy,
  updatingFitCheck = false,
  hasGeminiKey,
  onRerunFitCheck,
  onOpenProfile,
  onSaveIntel,
  onSaveAndDraft,
  onSaveDeepDossier,
  onMarkLostNoFit,
  onPause30Days,
  onClose,
  onToast,
}: MyWorkFitCheckCardProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [savedIntel, setSavedIntel] = useState(Boolean(savedAt));

  // Stage 2: Optional Full Deep Research (deep-research-preview-04-2026)
  const [deepJob, setDeepJob] = useState<DeepResearchPollResult | null>(null);
  const [deepError, setDeepError] = useState('');
  const [deepSaved, setDeepSaved] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const deepRunning =
    deepJob !== null && (deepJob.status === 'in_progress' || deepJob.status === 'queued');

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function pollDeep(interactionId: string) {
    try {
      const res = await fetch(
        `/api/ai/deep-research?id=${encodeURIComponent(interactionId)}`,
        { cache: 'no-store' }
      );
      const json = (await res.json().catch(() => ({}))) as DeepResearchPollResult & {
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || `Poll failed (HTTP ${res.status})`);
      setDeepJob(json);
      if (json.status === 'completed' || json.status === 'failed' || json.status === 'cancelled') {
        if (pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
        if (json.status === 'completed') {
          onToast?.(`Full Deep Research dossier completed for ${companyName}.`);
        }
      }
    } catch (err) {
      setDeepError(err instanceof Error ? err.message : 'Failed to poll Deep Research.');
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    }
  }

  async function handleStartDeepResearch() {
    setBusyAction('deep');
    setDeepError('');
    setDeepSaved(false);
    try {
      const focus = [
        fitCheck.what_they_need.length > 0
          ? `Verify these needs: ${fitCheck.what_they_need.join('; ')}`
          : '',
        fitCheck.recommended_pilot_offer
          ? `Validate feasibility & buyer roles for this ACES offer: ${fitCheck.recommended_pilot_offer}`
          : '',
      ]
        .filter(Boolean)
        .join(' | ');

      const res = await fetch('/api/ai/deep-research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          focus_prompt: focus || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        interaction_id?: string;
        status?: string;
        agent?: string;
        error?: string;
      };
      if (!res.ok || !json.interaction_id) {
        throw new Error(json.error || `Deep Research failed to start (HTTP ${res.status}).`);
      }

      const id = json.interaction_id;
      setDeepJob({
        interaction_id: id,
        agent: json.agent || 'deep-research-preview-04-2026',
        status: json.status || 'in_progress',
        report: '',
        buying_signal_summary: '',
      });
      onToast?.(`Launched Full Deep Research for ${companyName} — polling every 8s.`);

      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => {
        void pollDeep(id);
      }, 8000);
    } catch (err) {
      setDeepError(err instanceof Error ? err.message : 'Could not launch Deep Research.');
    } finally {
      setBusyAction(null);
    }
  }

  const verdictTone =
    fitCheck.verdict === 'approach'
      ? 'fitcheck-go'
      : fitCheck.verdict === 'skip'
        ? 'fitcheck-skip'
        : 'fitcheck-review';

  const serviceLineMeta =
    fitCheck.recommended_service_line !== 'none'
      ? SERVICE_LINE_MAP[fitCheck.recommended_service_line]
      : null;

  const builtSignal =
    fitCheck.what_they_need.length > 0
      ? fitCheck.what_they_need.join(' · ')
      : fitCheck.honest_assessment;

  return (
    <div className={`fitcheck-card ${verdictTone}`}>
      <div className="fitcheck-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {fitCheck.verdict === 'approach' ? (
            <span className="pill pill-ok">
              <ShieldCheck size={12} /> APPROACH (GO) · {pct(fitCheck.can_aces_help_probability)} fit
            </span>
          ) : fitCheck.verdict === 'skip' ? (
            <span className="pill pill-danger">
              <Ban size={12} /> SKIP — DO NOT APPROACH · {pct(fitCheck.can_aces_help_probability)} fit
            </span>
          ) : (
            <span className="pill pill-warn">
              <AlertTriangle size={12} /> REVIEW FIRST · {pct(fitCheck.can_aces_help_probability)} fit
            </span>
          )}

          {serviceLineMeta ? (
            <span className="pill pill-blue">
              Best Offer: {serviceLineMeta.shortLabel} ({pct(fitCheck.service_line_confidence)})
            </span>
          ) : (
            <span className="pill">No Strong ACES Service Fit</span>
          )}

          <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
            {savedAt
              ? `Saved ${new Date(savedAt).toLocaleDateString()}${savedBy ? ` · ${savedBy}` : ''}`
              : `${fitCheck.grounded ? 'Live Google Search' : 'CRM Analysis'} · ${fitCheck.decision_model}`}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          {onRerunFitCheck && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ minHeight: 26, padding: '2px 8px', fontSize: 11.5 }}
              disabled={updatingFitCheck || !hasGeminiKey}
              onClick={onRerunFitCheck}
              title="Re-run Fit Check with latest web signals and update the saved intel"
            >
              <RefreshCw size={11} className={updatingFitCheck ? 'spin' : ''} />{' '}
              {updatingFitCheck ? 'Updating…' : 'Update Fit Check'}
            </button>
          )}
          {onOpenProfile && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ minHeight: 26, padding: '2px 8px', fontSize: 11.5 }}
              onClick={onOpenProfile}
              title="Open full Company Profile & PDF Export"
            >
              Profile ↗
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: 26, padding: '2px 6px' }}
            onClick={onClose}
            title="Hide fit check panel"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      <p style={{ margin: '6px 0 0', fontSize: 13, fontWeight: 600, color: 'var(--ink)' }}>
        {fitCheck.honest_assessment}
      </p>
      <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--muted)' }}>
        {fitCheck.company_summary}
      </p>

      <div className="fitcheck-grid">
        <div className="decision-subcard">
          <div className="decision-subcard-title">What {companyName} Actually Needs</div>
          {fitCheck.what_they_need.length > 0 ? (
            <ul className="fitcheck-list">
              {fitCheck.what_they_need.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          ) : (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>
              No clear AI data, evaluation, systems, or agent need verified.
            </p>
          )}
          {fitCheck.citations.length > 0 && (
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
              {fitCheck.citations.slice(0, 3).map((c) => (
                <a
                  key={c.url}
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ fontSize: 10.5, color: 'var(--blue)' }}
                >
                  {c.title.slice(0, 34)} <ExternalLink size={10} />
                </a>
              ))}
            </div>
          )}
        </div>

        <div className="decision-subcard">
          <div className="decision-subcard-title">
            {fitCheck.verdict === 'skip' ? 'Why ACES Should Skip' : 'What ACES Can Offer Them'}
          </div>
          {fitCheck.verdict === 'skip' ? (
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--danger)' }}>
              {fitCheck.why_not_to_approach ||
                'No credible, concrete ACES Intelligence offer was identified for this company.'}
            </p>
          ) : (
            <>
              {fitCheck.what_we_can_offer.length > 0 && (
                <ul className="fitcheck-list">
                  {fitCheck.what_we_can_offer.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              )}
              {fitCheck.recommended_pilot_offer && (
                <div className="fitcheck-pilot-box">
                  <strong>Recommended Pilot:</strong> {fitCheck.recommended_pilot_offer}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Action Bar */}
      <div className="fitcheck-actions">
        {(fitCheck.verdict === 'skip' || fitCheck.verdict === 'review') && (
          <>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('lost');
                try {
                  await onMarkLostNoFit(
                    `No ACES fit (${pct(fitCheck.can_aces_help_probability)}): ${
                      fitCheck.why_not_to_approach || fitCheck.honest_assessment
                    }`.slice(0, 260)
                  );
                } finally {
                  setBusyAction(null);
                }
              }}
            >
              <Ban size={12} />{' '}
              {busyAction === 'lost' ? 'Marking Lost…' : 'Mark Lost (No ACES Fit)'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('pause');
                try {
                  await onPause30Days();
                } finally {
                  setBusyAction(null);
                }
              }}
            >
              <PauseCircle size={12} /> {busyAction === 'pause' ? 'Pausing…' : 'Pause 30d'}
            </button>
          </>
        )}

        {fitCheck.verdict !== 'skip' && (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('draft');
                try {
                  await onSaveAndDraft({
                    buying_signal: builtSignal,
                    proposed_pitch:
                      fitCheck.recommended_pilot_offer || fitCheck.what_we_can_offer[0] || '',
                    service_line:
                      fitCheck.recommended_service_line !== 'none'
                        ? fitCheck.recommended_service_line
                        : undefined,
                    fit_check: fitCheck,
                  });
                  setSavedIntel(true);
                } finally {
                  setBusyAction(null);
                }
              }}
            >
              <Send size={12} /> Save Intel &amp; Draft Pitch
            </button>

            <button
              type="button"
              className="btn btn-ok btn-sm"
              disabled={busyAction !== null}
              onClick={async () => {
                setBusyAction('save');
                try {
                  await onSaveIntel({
                    buying_signal: builtSignal,
                    proposed_pitch:
                      fitCheck.recommended_pilot_offer || fitCheck.what_we_can_offer[0] || undefined,
                    service_fit:
                      fitCheck.recommended_service_line !== 'none'
                        ? [fitCheck.recommended_service_line]
                        : undefined,
                    fit_check: fitCheck,
                  });
                  setSavedIntel(true);
                } finally {
                  setBusyAction(null);
                }
              }}
            >
              <CheckCircle2 size={12} />{' '}
              {savedIntel ? 'Saved to Profile (Update)' : 'Save Intel to Profile'}
            </button>
          </>
        )}

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!hasGeminiKey || busyAction !== null || deepRunning}
          onClick={handleStartDeepResearch}
          title="Stage 2: Launch full background Deep Research (deep-research-preview-04-2026)"
        >
          {deepRunning || busyAction === 'deep' ? (
            <>
              <RefreshCw size={12} className="spin" /> Running Deep Research…
            </>
          ) : (
            <>
              <FileSearch size={12} />{' '}
              {deepJob?.report ? 'Re-run Deep Research' : 'Run Full Deep Research'}
            </>
          )}
        </button>
      </div>

      {/* Stage 2: Full Deep Research Dossier Output */}
      {deepError && (
        <div className="banner banner-danger" style={{ marginTop: 8 }}>
          <span>{deepError}</span>
        </div>
      )}

      {deepRunning && deepJob && (
        <div className="banner" style={{ marginTop: 8 }}>
          <RefreshCw size={14} className="spin" style={{ flexShrink: 0 }} />
          <div style={{ fontSize: 12 }}>
            <strong>Full Deep Research running</strong> (<span className="mono">{deepJob.agent}</span>{' '}
            · {deepJob.status}). Investigating {companyName}&apos;s funding, leadership, AI/data stack,
            and best ACES offer — polling automatically.
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => pollDeep(deepJob.interaction_id)}
          >
            Check Now
          </button>
        </div>
      )}

      {deepJob?.status === 'completed' && deepJob.report && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="kicker">
              <Sparkles size={11} /> FULL DEEP RESEARCH DOSSIER ({deepJob.agent.toUpperCase()})
            </span>
            <button
              type="button"
              className="btn btn-ok btn-sm"
              disabled={busyAction !== null || deepSaved}
              onClick={async () => {
                setBusyAction('save-deep');
                try {
                  const header = `\n\n--- Deep Research Account Dossier (${new Date().toISOString().slice(0, 10)}) ---\n`;
                  await onSaveDeepDossier({
                    notesAppend: `${header}${deepJob.report}`,
                    buyingSignal: deepJob.buying_signal_summary || undefined,
                    report: deepJob.report,
                    agent: deepJob.agent,
                  });
                  setDeepSaved(true);
                } finally {
                  setBusyAction(null);
                }
              }}
            >
              <CheckCircle2 size={12} />{' '}
              {deepSaved ? 'Dossier Saved to Company Profile' : 'Save Full Dossier to Profile'}
            </button>
          </div>
          <div className="dossier-report-box">{deepJob.report}</div>
        </div>
      )}
    </div>
  );
}
