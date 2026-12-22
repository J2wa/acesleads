'use client';

import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  addDaysIsoDate,
  buildAcesMailComposeUrl,
  SERVICE_LINES,
} from '@/lib/constants';
import {
  copyRichEmailToClipboard,
  extractFooterSenderFromBody,
  formatEmailBody,
  getEmailLogoUrl,
} from '@/lib/email-format';
import {
  deleteFollowUpSequence,
  loadFollowUpSequences,
  markSequenceTouchSent,
  saveFollowUpSequence,
  subscribeFollowUpSequences,
} from '@/lib/sequence-store';
import type {
  FollowUpSequence,
  FollowUpTouch,
  Opportunity,
  SavedSequenceIntel,
  ServiceLine,
} from '@/lib/types';

interface SequenceToolProps {
  companyId: string;
  companyName: string;
  primaryEmail: string;
  defaultServiceLine: ServiceLine;
  opportunity?: Opportunity;
  hasGeminiKey: boolean;
  savedSequence?: SavedSequenceIntel | null;
  onSaveSequence?: (seq: FollowUpSequence) => Promise<void>;
  onScheduleNextTouch?: (
    opportunityId: string,
    patch: { next_action: string; next_action_date: string }
  ) => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

export default function SequenceTool({
  companyId,
  companyName,
  primaryEmail,
  defaultServiceLine,
  opportunity,
  hasGeminiKey,
  savedSequence,
  onSaveSequence,
  onScheduleNextTouch,
  onToast,
}: SequenceToolProps) {
  const [serviceLine, setServiceLine] = useState<ServiceLine>(defaultServiceLine);
  const [extraInstructions, setExtraInstructions] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [sequence, setSequence] = useState<FollowUpSequence | null>(
    savedSequence?.data || null
  );

  useEffect(() => {
    const sync = () => {
      const found =
        loadFollowUpSequences().find((s) => s.company_id === companyId) ||
        savedSequence?.data ||
        null;
      setSequence(found);
    };
    sync();
    return subscribeFollowUpSequences(sync);
  }, [companyId, savedSequence]);

  async function handleGenerate() {
    setGenerating(true);
    setError('');
    try {
      const res = await fetch('/api/ai/sequence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          service_line: serviceLine,
          extra_instructions: extraInstructions.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        touches?: FollowUpTouch[];
        model?: string;
        service_line?: ServiceLine;
        error?: string;
      };
      if (!res.ok || !json.touches) {
        throw new Error(json.error || `Failed to generate sequence (HTTP ${res.status}).`);
      }

      const nextSeq: FollowUpSequence = {
        id: `seq-${companyId}-${Date.now()}`,
        company_id: companyId,
        company_name: companyName,
        opportunity_id: opportunity?.id || null,
        contact_email: primaryEmail,
        service_line: json.service_line || serviceLine,
        model: json.model || 'gemini-4-hydrogen',
        created_at: new Date().toISOString(),
        touches: json.touches,
      };
      saveFollowUpSequence(nextSeq);
      setSequence(nextSeq);
      if (onSaveSequence) {
        await onSaveSequence(nextSeq).catch(() => {});
      }

      if (opportunity && onScheduleNextTouch && nextSeq.touches[0]) {
        await onScheduleNextTouch(opportunity.id, {
          next_action: `Sequence Touch 1/4 (${nextSeq.touches[0].label}): ${nextSeq.touches[0].subject}`,
          next_action_date: addDaysIsoDate(0),
        });
      }
      onToast?.(`Generated & saved 4-touch cadence (Day 1→3→7→14) for ${companyName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate cadence.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleOpenTouchInGmail(touch: FollowUpTouch) {
    const sender = extractFooterSenderFromBody(touch.body);
    const formatted = formatEmailBody(touch.body, {
      companyName,
      channel: 'email',
      senderName: sender.senderName,
      senderTitle: sender.senderTitle,
      includeFooter: true,
    });
    try {
      const { richCopied } = await copyRichEmailToClipboard({
        plainBody: formatted,
        senderName: sender.senderName,
        senderTitle: sender.senderTitle,
        logoUrl: getEmailLogoUrl(),
        includeLogoFooter: true,
      });
      if (richCopied) {
        onToast?.(
          'Opened ACES Mail & copied rich ACES logo signature — paste with Ctrl/Cmd+V if you want the logo!'
        );
      }
    } catch {
      // Proceed to open ACES Mail compose URL
    }
    const url = buildAcesMailComposeUrl({
      to: sequence?.contact_email || primaryEmail,
      subject: touch.subject,
      body: formatted,
    });
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function handleMarkSent(touch: FollowUpTouch) {
    const updated = markSequenceTouchSent(companyId, touch.step);
    if (!updated) return;
    setSequence(updated);
    const nextPending = updated.touches.find((t) => !t.sent_at);
    if (opportunity && onScheduleNextTouch) {
      if (nextPending) {
        const deltaDays = Math.max(1, nextPending.day_offset - touch.day_offset);
        await onScheduleNextTouch(opportunity.id, {
          next_action: `Sequence Touch ${nextPending.step}/4 (${nextPending.label}): ${nextPending.subject}`,
          next_action_date: addDaysIsoDate(deltaDays),
        });
      } else {
        await onScheduleNextTouch(opportunity.id, {
          next_action: '4-touch sequence completed — review for next step or pause',
          next_action_date: addDaysIsoDate(7),
        });
      }
    }
    onToast?.(
      nextPending
        ? `Marked Touch ${touch.step} sent · Next up: ${nextPending.label}`
        : `Completed all 4 sequence touches for ${companyName}!`
    );
  }

  const nextTouch = sequence?.touches.find((t) => !t.sent_at) || null;
  const sentCount = sequence ? sequence.touches.filter((t) => Boolean(t.sent_at)).length : 0;

  return (
    <div className="tool-pane">
      <div className="decision-panel-head">
        <div>
          <span className="kicker">
            <CalendarClock size={12} /> SALES TOOL · MULTI-TOUCH SEQUENCE (DAY 1 → 3 → 7 → 14)
          </span>
          <h3 className="card-title" style={{ marginTop: 2 }}>
            4-Step Follow-Up Cadence
          </h3>
        </div>
        <div className="decision-panel-actions">
          {sequence && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                deleteFollowUpSequence(companyId);
                setSequence(null);
              }}
              title="Clear saved sequence"
            >
              <Trash2 size={13} /> Clear
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={generating || !hasGeminiKey}
            onClick={handleGenerate}
          >
            {generating ? (
              <>
                <RefreshCw size={13} className="spin" /> Building…
              </>
            ) : (
              <>
                <Sparkles size={13} /> {sequence ? 'Regenerate Cadence' : 'Generate 4-Touch Cadence'}
              </>
            )}
          </button>
        </div>
      </div>

      {!hasGeminiKey && (
        <div className="banner banner-warn" style={{ marginTop: 10 }}>
          <span>
            Add a Gemini API key in <strong>Team &amp; Settings</strong> to generate 4-touch email
            sequences.
          </span>
        </div>
      )}

      {error && (
        <div className="banner banner-danger" style={{ marginTop: 10 }}>
          <span>{error}</span>
        </div>
      )}

      <div className="form-grid" style={{ marginTop: 10 }}>
        <div className="field">
          <label>Service Line Focus</label>
          <select
            className="select"
            value={serviceLine}
            disabled={generating}
            onChange={(e) => setServiceLine(e.target.value as ServiceLine)}
          >
            {SERVICE_LINES.map((sl) => (
              <option key={sl.id} value={sl.id}>
                {sl.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Optional Angle / Offer Note</label>
          <input
            className="input"
            placeholder="e.g. Emphasize Tagalog QA & 5-day turnaround"
            value={extraInstructions}
            disabled={generating}
            onChange={(e) => setExtraInstructions(e.target.value)}
          />
        </div>
      </div>

      {sequence && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span className="pill pill-blue">
              Progress: {sentCount}/{sequence.touches.length} touches sent
            </span>
            {nextTouch && (
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--blue)' }}>
                Next up: Touch {nextTouch.step} ({nextTouch.label}) · tracked in My Work
              </span>
            )}
          </div>

          {sequence.touches.map((touch) => {
            const isSent = Boolean(touch.sent_at);
            const isNext = nextTouch?.step === touch.step;
            return (
              <div
                key={touch.step}
                className={`decision-subcard ${isNext ? 'sequence-touch-next' : ''}`}
              >
                <div className="decision-subcard-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`pill mono ${isSent ? 'pill-ok' : isNext ? 'pill-blue' : ''}`}>
                      Day {touch.day_offset}
                    </span>
                    <strong style={{ fontSize: 12.5, color: 'var(--ink)' }}>{touch.label}</strong>
                    {isSent && <span className="pill pill-ok">Sent</span>}
                    {isNext && <span className="pill pill-blue">Next Touch</span>}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleOpenTouchInGmail(touch)}
                    >
                      <ExternalLink size={12} /> Open in ACES Mail
                    </button>
                    {!isSent && (
                      <button
                        type="button"
                        className="btn btn-ok btn-sm"
                        onClick={() => handleMarkSent(touch)}
                      >
                        <CheckCircle2 size={12} /> Mark Sent
                      </button>
                    )}
                  </div>
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--blue)' }}>
                  Subject: {touch.subject}
                </div>
                <pre className="tool-email-preview">{touch.body}</pre>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
