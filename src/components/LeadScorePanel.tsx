'use client';

import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Gauge,
  Paperclip,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { SERVICE_LINE_MAP } from '@/lib/constants';
import type {
  FitTier,
  LeadDecisionAttachmentInput,
  LeadDecisionScore,
  LeadDecisionTriageVerdict,
  SavedLeadScoreIntel,
  ServiceLine,
} from '@/lib/types';

interface LeadScorePanelProps {
  companyId: string;
  companyName: string;
  hasGeminiKey: boolean;
  canEditCompany: boolean;
  currentPriority: '' | 'P0' | 'P1' | 'P2';
  currentFitTier: FitTier;
  currentServiceFit: ServiceLine[];
  savedIntel?: SavedLeadScoreIntel | null;
  onSaveIntel?: (score: LeadDecisionScore) => Promise<void>;
  onApplyRecommendation: (
    patch: {
      priority: 'P0' | 'P1' | 'P2';
      fit_tier: FitTier;
      service_fit: ServiceLine[];
    },
    saveImmediately: boolean
  ) => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

const ACCEPTED_FILE_TYPES = 'application/pdf,image/png,image/jpeg,image/webp';
const MAX_UPLOAD_BYTES = 7 * 1024 * 1024;

function pct(prob: number): string {
  return `${Math.round(Math.max(0, Math.min(1, prob)) * 100)}%`;
}

function verdictMeta(verdict: LeadDecisionTriageVerdict): {
  label: string;
  pillClass: string;
} {
  if (verdict === 'auto_qualify') {
    return { label: 'Ready to Qualify', pillClass: 'pill-ok' };
  }
  if (verdict === 'hold_or_enrich') {
    return { label: 'Hold / Enrich First', pillClass: 'pill-warn' };
  }
  return { label: 'Review Recommended', pillClass: 'pill-blue' };
}

function fitTierLabel(tier: FitTier): string {
  if (tier === 'high') return 'High Fit';
  if (tier === 'medium') return 'Medium Fit';
  return 'Exploratory';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export default function LeadScorePanel({
  companyId,
  companyName,
  hasGeminiKey,
  canEditCompany,
  currentPriority,
  currentFitTier,
  currentServiceFit,
  savedIntel,
  onSaveIntel,
  onApplyRecommendation,
  onToast,
}: LeadScorePanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [scoring, setScoring] = useState(false);
  const [applying, setApplying] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savedToProfile, setSavedToProfile] = useState(Boolean(savedIntel?.data));
  const [error, setError] = useState('');
  const [score, setScore] = useState<LeadDecisionScore | null>(savedIntel?.data || null);
  const [attachment, setAttachment] = useState<LeadDecisionAttachmentInput | null>(null);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');

    const mime = file.type as LeadDecisionAttachmentInput['mime_type'];
    if (
      mime !== 'application/pdf' &&
      mime !== 'image/png' &&
      mime !== 'image/jpeg' &&
      mime !== 'image/webp'
    ) {
      setError('Upload a PDF (RFP / deck) or PNG/JPEG/WebP screenshot.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setError('File exceeds 7 MB limit. Choose a smaller PDF or screenshot.');
      e.target.value = '';
      return;
    }

    try {
      const dataBase64 = await readFileAsBase64(file);
      setAttachment({
        name: file.name,
        mime_type: mime,
        data_base64: dataBase64,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read file.');
    }
  }

  async function handleRunScoring() {
    setScoring(true);
    setError('');
    try {
      const res = await fetch('/api/ai/score-lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          attachment,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        score?: LeadDecisionScore;
        error?: string;
      };
      if (!res.ok || !json.score) {
        setError(json.error || `Lead scoring failed (HTTP ${res.status}).`);
        return;
      }
      setScore(json.score);
      setSavedToProfile(false);
      onToast?.(
        `Calibrated score ready for ${companyName}: ${json.score.recommended_priority} · ${json.score.outreach_readiness.normalized_score}/100`
      );
    } catch {
      setError('Network error while contacting Gemini Decisions API.');
    } finally {
      setScoring(false);
    }
  }

  async function handleSaveToProfile() {
    if (!score || !onSaveIntel) return;
    setSavingProfile(true);
    try {
      await onSaveIntel(score);
      setSavedToProfile(true);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleApply(saveImmediately: boolean) {
    if (!score) return;
    setApplying(true);
    try {
      await onApplyRecommendation(
        {
          priority: score.recommended_priority,
          fit_tier: score.recommended_fit_tier,
          service_fit: score.recommended_service_fit,
        },
        saveImmediately
      );
      if (saveImmediately && onSaveIntel) {
        await onSaveIntel(score);
        setSavedToProfile(true);
      }
    } finally {
      setApplying(false);
    }
  }

  const alreadyMatches =
    score !== null &&
    currentPriority === score.recommended_priority &&
    currentFitTier === score.recommended_fit_tier &&
    currentServiceFit.length === score.recommended_service_fit.length &&
    score.recommended_service_fit.every((s) => currentServiceFit.includes(s));

  const verdict = score ? verdictMeta(score.triage_verdict) : null;

  return (
    <div className="tool-pane">
      <div className="decision-panel-head">
        <div>
          <span className="kicker">
            <Gauge size={12} /> AI TOOL · CALIBRATED LEAD SCORER (GEMINI-DECISION-1)
          </span>
          <h3 className="card-title" style={{ marginTop: 2 }}>
            Calibrated Lead Fit &amp; Readiness Score
          </h3>
        </div>

        <div className="decision-panel-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_FILE_TYPES}
            style={{ display: 'none' }}
            onChange={handleFileSelect}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={scoring}
            onClick={() => fileInputRef.current?.click()}
            title="Optionally include an RFP PDF or screenshot in the Gemini Decision 1 evaluation"
          >
            <Paperclip size={13} /> {attachment ? 'Change File' : 'Attach PDF / Image'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={scoring || !hasGeminiKey}
            onClick={handleRunScoring}
          >
            {scoring ? (
              <>
                <RefreshCw size={13} className="spin" /> Scoring…
              </>
            ) : (
              <>
                <Sparkles size={13} /> {score ? 'Re-score Lead' : 'Score with Decision 1'}
              </>
            )}
          </button>
        </div>
      </div>

      {attachment && (
        <div className="decision-attachment-chip">
          <Paperclip size={12} />
          <span className="mono" style={{ fontSize: 11.5 }}>
            {attachment.name}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ minHeight: 22, padding: '2px 6px' }}
            onClick={() => {
              setAttachment(null);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
            aria-label="Remove attachment"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {!hasGeminiKey && (
        <div className="banner banner-warn" style={{ marginTop: 10 }}>
          <span>
            Add a Gemini API key in <strong>Team &amp; Settings</strong> to score this lead with{' '}
            <span className="mono">gemini-decision-1</span> (calibrated probabilities, zero output
            tokens).
          </span>
        </div>
      )}

      {error && (
        <div className="banner banner-danger" style={{ marginTop: 10 }}>
          <span>{error}</span>
        </div>
      )}

      {!score && hasGeminiKey && !error && (
        <p style={{ margin: '10px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
          Runs 8 parallel calibrated checks (<span className="mono">noul</span>,{' '}
          <span className="mono">choice</span>, and <span className="mono">score</span>) over this
          company&apos;s buying signal, contacts, outreach history, and any optional RFP PDF or
          screenshot in one pass.
        </p>
      )}

      {score && verdict && (
        <div className="decision-results">
          {/* Top summary strip */}
          <div className="decision-summary-row">
            <div className="decision-readiness-box">
              <div className="decision-readiness-num mono">
                {score.outreach_readiness.normalized_score}
                <span className="decision-readiness-denom">/100</span>
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className={`pill ${verdict.pillClass}`}>{verdict.label}</span>
                  <span className="pill">
                    Outreach now: <strong className="mono">{pct(score.worth_immediate_outreach.probability)}</strong>
                  </span>
                </div>
                <p style={{ margin: '5px 0 0', fontSize: 12.5, color: 'var(--ink-2)' }}>
                  {score.triage_summary}
                </p>
                {score.outreach_readiness.top_level_label && (
                  <p style={{ margin: '3px 0 0', fontSize: 11.5, color: 'var(--muted)' }}>
                    Rubric ({score.outreach_readiness.expected_level}/{score.outreach_readiness.max_level} · conf{' '}
                    {pct(score.outreach_readiness.confidence)}): {score.outreach_readiness.top_level_label}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Priority + Fit Tier calibrated choice cards */}
          <div className="decision-choice-grid">
            <div className="decision-subcard">
              <div className="decision-subcard-head">
                <span className="decision-subcard-title">Priority</span>
                <span className="mono decision-conf">
                  {score.priority.choice} · {pct(score.priority.confidence)} conf
                </span>
              </div>
              <div className="decision-bars">
                {(['P0', 'P1', 'P2'] as const).map((tier) => {
                  const p = score.priority.probabilities[tier] ?? 0;
                  const isWinner = score.priority.choice === tier;
                  return (
                    <div key={tier} className="decision-bar-row">
                      <span className={`mono decision-bar-label ${isWinner ? 'winner' : ''}`}>
                        {tier}
                      </span>
                      <div className="decision-bar-track">
                        <div
                          className={`decision-bar-fill ${isWinner ? 'winner' : ''}`}
                          style={{ width: `${Math.round(p * 100)}%` }}
                        />
                      </div>
                      <span className="mono decision-bar-val">{pct(p)}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="decision-subcard">
              <div className="decision-subcard-head">
                <span className="decision-subcard-title">ICP Fit Tier</span>
                <span className="mono decision-conf">
                  {fitTierLabel(score.fit_tier.choice)} · {pct(score.fit_tier.confidence)} conf
                </span>
              </div>
              <div className="decision-bars">
                {(['high', 'medium', 'exploratory'] as const).map((tier) => {
                  const p = score.fit_tier.probabilities[tier] ?? 0;
                  const isWinner = score.fit_tier.choice === tier;
                  return (
                    <div key={tier} className="decision-bar-row">
                      <span className={`decision-bar-label ${isWinner ? 'winner' : ''}`}>
                        {tier === 'high' ? 'High' : tier === 'medium' ? 'Med' : 'Expl'}
                      </span>
                      <div className="decision-bar-track">
                        <div
                          className={`decision-bar-fill ${isWinner ? 'winner' : ''}`}
                          style={{ width: `${Math.round(p * 100)}%` }}
                        />
                      </div>
                      <span className="mono decision-bar-val">{pct(p)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* ACES Service Line Fit probabilities */}
          <div className="decision-subcard">
            <div className="decision-subcard-head">
              <span className="decision-subcard-title">ACES Service Line Fit (Calibrated P(yes))</span>
              <span className="mono decision-conf">Threshold ≥ 55%</span>
            </div>
            <div className="decision-bars">
              {score.service_fit_scores.map((item) => {
                const meta = SERVICE_LINE_MAP[item.service_line];
                return (
                  <div key={item.service_line} className="decision-bar-row decision-bar-row-wide">
                    <span className={`decision-bar-label-wide ${item.recommended ? 'winner' : ''}`}>
                      <span className="mono" style={{ opacity: 0.75, marginRight: 5 }}>
                        {meta.code}
                      </span>
                      {meta.shortLabel}
                    </span>
                    <div className="decision-bar-track">
                      <div
                        className={`decision-bar-fill ${item.recommended ? 'winner' : ''}`}
                        style={{ width: `${Math.round(item.probability * 100)}%` }}
                      />
                    </div>
                    <span className="mono decision-bar-val">{pct(item.probability)}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer: apply buttons + token telemetry */}
          <div className="decision-footer">
            <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
              {savedIntel?.saved_at && savedToProfile
                ? `Saved ${new Date(savedIntel.saved_at).toLocaleDateString()}${savedIntel.saved_by ? ` (${savedIntel.saved_by})` : ''} · `
                : ''}
              {score.model} · {score.usage.total_input_tokens.toLocaleString()} in /{' '}
              {score.usage.total_output_tokens} out tokens
              {score.attachment_included ? ` · + ${score.attachment_included}` : ''}
            </span>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {onSaveIntel && (
                <button
                  type="button"
                  className={`btn btn-sm ${savedToProfile ? 'btn-secondary' : 'btn-primary'}`}
                  disabled={savingProfile || savedToProfile}
                  onClick={handleSaveToProfile}
                >
                  <CheckCircle2 size={13} />{' '}
                  {savedToProfile
                    ? 'Saved to Profile'
                    : savingProfile
                      ? 'Saving…'
                      : 'Save Score to Profile'}
                </button>
              )}
              {canEditCompany && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={applying || alreadyMatches}
                    onClick={() => handleApply(false)}
                  >
                    Apply to Form
                  </button>
                  <button
                    type="button"
                    className="btn btn-ok btn-sm"
                    disabled={applying || alreadyMatches}
                    onClick={() => handleApply(true)}
                  >
                    <CheckCircle2 size={13} />{' '}
                    {alreadyMatches
                      ? 'Qualification Applied'
                      : applying
                        ? 'Saving…'
                        : 'Apply & Save'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
