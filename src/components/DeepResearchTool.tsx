'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileSearch, RefreshCw, Sparkles } from 'lucide-react';
import type { DeepResearchPollResult, SavedDeepResearchIntel } from '@/lib/types';

interface DeepResearchToolProps {
  companyId: string;
  companyName: string;
  hasGeminiKey: boolean;
  canEditCompany: boolean;
  savedDossier?: SavedDeepResearchIntel | null;
  onSaveDossier: (patch: {
    notesAppend: string;
    buyingSignal?: string;
    report: string;
    agent?: string;
    focusPrompt?: string;
  }) => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

export default function DeepResearchTool({
  companyId,
  companyName,
  hasGeminiKey,
  canEditCompany,
  savedDossier,
  onSaveDossier,
  onToast,
}: DeepResearchToolProps) {
  const [focusPrompt, setFocusPrompt] = useState(savedDossier?.focus_prompt || '');
  const [starting, setStarting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(Boolean(savedDossier?.report));
  const [error, setError] = useState('');
  const [job, setJob] = useState<DeepResearchPollResult | null>(
    savedDossier?.report
      ? {
          interaction_id: 'saved-dossier',
          agent: savedDossier.agent || 'deep-research-preview-04-2026',
          status: 'completed',
          report: savedDossier.report,
          buying_signal_summary: savedDossier.buying_signal_summary || '',
        }
      : null
  );
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const isRunning =
    job !== null && (job.status === 'in_progress' || job.status === 'queued');

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  async function pollOnce(interactionId: string) {
    try {
      const res = await fetch(
        `/api/ai/deep-research?id=${encodeURIComponent(interactionId)}`,
        { cache: 'no-store' }
      );
      const json = (await res.json().catch(() => ({}))) as DeepResearchPollResult & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || `Poll failed (HTTP ${res.status})`);
      }
      setJob(json);
      if (json.status === 'completed' || json.status === 'failed' || json.status === 'cancelled') {
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        if (json.status === 'completed') {
          onToast?.(`Deep Research dossier completed for ${companyName}.`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to poll Deep Research job.');
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    }
  }

  async function handleStartResearch() {
    setStarting(true);
    setError('');
    setSaved(false);
    try {
      const res = await fetch('/api/ai/deep-research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          focus_prompt: focusPrompt.trim() || undefined,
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

      const initial: DeepResearchPollResult = {
        interaction_id: json.interaction_id,
        agent: json.agent || 'deep-research-preview-04-2026',
        status: json.status || 'in_progress',
        report: '',
        buying_signal_summary: '',
      };
      setJob(initial);
      onToast?.(`Deep Research launched for ${companyName} — polling automatically.`);

      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      const id = json.interaction_id;
      pollTimerRef.current = setInterval(() => {
        void pollOnce(id);
      }, 8000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start Deep Research.');
    } finally {
      setStarting(false);
    }
  }

  async function handleSaveToCrm(includeBuyingSignal: boolean) {
    if (!job?.report) return;
    setSaving(true);
    try {
      const header = `\n\n--- Deep Research Account Dossier (${new Date().toISOString().slice(0, 10)}) ---\n`;
      await onSaveDossier({
        notesAppend: `${header}${job.report}`,
        buyingSignal: includeBuyingSignal && job.buying_signal_summary ? job.buying_signal_summary : undefined,
        report: job.report,
        agent: job.agent,
        focusPrompt: focusPrompt.trim() || undefined,
      });
      setSaved(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="tool-pane">
      <div className="decision-panel-head">
        <div>
          <span className="kicker">
            <FileSearch size={12} /> AI TOOL · DEEP RESEARCH DOSSIER (DEEP-RESEARCH-PREVIEW-04-2026)
          </span>
          <h3 className="card-title" style={{ marginTop: 2 }}>
            Deep Research Account Dossier
          </h3>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={starting || isRunning || !hasGeminiKey}
          onClick={handleStartResearch}
        >
          {starting || isRunning ? (
            <>
              <RefreshCw size={13} className="spin" /> {starting ? 'Launching…' : 'Researching…'}
            </>
          ) : (
            <>
              <Sparkles size={13} /> {job?.report ? 'Run Again' : 'Run Deep Research'}
            </>
          )}
        </button>
      </div>

      {!hasGeminiKey && (
        <div className="banner banner-warn" style={{ marginTop: 10 }}>
          <span>
            Add a Gemini API key in <strong>Team &amp; Settings</strong> to launch background Deep
            Research dossiers.
          </span>
        </div>
      )}

      {error && (
        <div className="banner banner-danger" style={{ marginTop: 10 }}>
          <span>{error}</span>
        </div>
      )}

      <div className="field" style={{ marginTop: 10 }}>
        <label>Optional Research Focus</label>
        <input
          className="input"
          disabled={starting || isRunning || !hasGeminiKey}
          placeholder="e.g. Recent funding, speech/vision AI models, open data/ML roles, leadership..."
          value={focusPrompt}
          onChange={(e) => setFocusPrompt(e.target.value)}
        />
      </div>

      {isRunning && job && (
        <div className="banner" style={{ marginTop: 10 }}>
          <RefreshCw size={15} className="spin" style={{ flexShrink: 0 }} />
          <div style={{ fontSize: 12.5 }}>
            <strong>Deep Research running in background</strong> (status:{' '}
            <span className="mono">{job.status}</span>). Investigating funding, leadership, AI/data
            stack, and hiring signals for {companyName} — polling every 8 seconds.
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => pollOnce(job.interaction_id)}
          >
            Check Now
          </button>
        </div>
      )}

      {job?.status === 'completed' && job.report && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {job.buying_signal_summary && (
            <div className="decision-subcard">
              <div className="decision-subcard-head">
                <span className="decision-subcard-title">Extracted Buying Signal</span>
                <span className="pill pill-ok">Ready for CRM</span>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-2)' }}>
                {job.buying_signal_summary}
              </p>
            </div>
          )}

          <div className="dossier-report-box">{job.report}</div>

          {canEditCompany && (
            <div className="decision-footer">
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                {job.agent} · {job.interaction_id.slice(0, 18)}…
              </span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={saving || saved}
                  onClick={() => handleSaveToCrm(false)}
                >
                  Save to Notes Only
                </button>
                <button
                  type="button"
                  className="btn btn-ok btn-sm"
                  disabled={saving || saved}
                  onClick={() => handleSaveToCrm(true)}
                >
                  <CheckCircle2 size={13} />{' '}
                  {saved ? 'Saved to Company Record' : saving ? 'Saving…' : 'Save to Notes & Buying Signal'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
