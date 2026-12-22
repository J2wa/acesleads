'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  MailCheck,
  RefreshCw,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  addDaysIsoDate,
  buildAcesMailComposeUrl,
  STAGE_LABEL_MAP,
} from '@/lib/constants';
import {
  copyRichEmailToClipboard,
  extractFooterSenderFromBody,
  formatEmailBody,
  getEmailLogoUrl,
} from '@/lib/email-format';
import type {
  Company,
  Contact,
  Opportunity,
  OpportunityStage,
  OutreachLog,
  ReplyClassificationResult,
  ReplyStatus,
} from '@/lib/types';

interface ReplyClassifierToolProps {
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  fixedCompanyId?: string;
  hasGeminiKey: boolean;
  onApplyClassification?: (payload: {
    companyId: string;
    latestOutreachLogId?: string;
    opportunityId?: string;
    replyStatus: ReplyStatus;
    recommendedStage: OpportunityStage;
    nextAction: string;
    nextActionDate: string;
    outcome: string;
  }) => Promise<void>;
  onSaveAnalysis?: (payload: {
    companyId: string;
    replyExcerpt: string;
    result: ReplyClassificationResult;
  }) => Promise<void>;
  onOpenComposerWithDraft?: (
    companyId: string,
    opportunityId: string | undefined,
    draft: {
      channel: 'email';
      subject: string;
      body: string;
      pitchSummary: string;
    }
  ) => void;
  onToast?: (msg: string, isError?: boolean) => void;
}

const REPLY_LABEL: Record<ReplyStatus, string> = {
  awaiting: 'Awaiting',
  positive: 'Positive Interest',
  neutral: 'Neutral / Info',
  objection: 'Objection',
  meeting_booked: 'Meeting Booked',
  no_response: 'Bounce / No Response',
};

function pct(v: number): string {
  return `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
}

export default function ReplyClassifierTool({
  companies,
  contacts,
  opportunities,
  outreachLogs,
  fixedCompanyId,
  hasGeminiKey,
  onApplyClassification,
  onSaveAnalysis,
  onOpenComposerWithDraft,
  onToast,
}: ReplyClassifierToolProps) {
  const [selectedCompanyId, setSelectedCompanyId] = useState(
    fixedCompanyId || companies[0]?.id || ''
  );
  const [replyText, setReplyText] = useState('');
  const [classifying, setClassifying] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ReplyClassificationResult | null>(null);

  const companyId = fixedCompanyId || selectedCompanyId;
  const company = companies.find((c) => c.id === companyId);
  const companyContacts = contacts.filter((c) => c.company_id === companyId);
  const primaryContact = companyContacts.find((c) => c.is_primary) || companyContacts[0];
  const companyOpps = opportunities.filter((o) => o.company_id === companyId);
  const latestLog = outreachLogs
    .filter((l) => l.company_id === companyId)
    .sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0];

  async function handleClassify() {
    if (!companyId) {
      setError('Select a company first.');
      return;
    }
    if (!replyText.trim()) {
      setError('Paste the prospect reply first.');
      return;
    }
    setClassifying(true);
    setError('');
    setApplied(false);
    try {
      const res = await fetch('/api/ai/classify-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: companyId,
          reply_text: replyText.trim(),
          original_subject: latestLog?.subject || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        result?: ReplyClassificationResult;
        error?: string;
      };
      if (!res.ok || !json.result) {
        throw new Error(json.error || `Reply classification failed (HTTP ${res.status}).`);
      }
      setResult(json.result);
      if (onSaveAnalysis) {
        await onSaveAnalysis({
          companyId,
          replyExcerpt: replyText.trim(),
          result: json.result,
        }).catch(() => {});
      }
      onToast?.(
        `Classified as ${REPLY_LABEL[json.result.reply_status]} (${pct(json.result.reply_status_confidence)} conf).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to classify reply.');
    } finally {
      setClassifying(false);
    }
  }

  async function handleApply() {
    if (!result || !onApplyClassification || !companyId) return;
    setApplying(true);
    try {
      await onApplyClassification({
        companyId,
        latestOutreachLogId: latestLog?.id,
        opportunityId: companyOpps[0]?.id,
        replyStatus: result.reply_status,
        recommendedStage: result.recommended_stage,
        nextAction: result.suggested_next_action,
        nextActionDate: addDaysIsoDate(result.suggested_next_action_days),
        outcome: result.summary,
      });
      setApplied(true);
    } finally {
      setApplying(false);
    }
  }

  async function handleOpenGmailReply() {
    if (!result) return;
    const sender = extractFooterSenderFromBody(result.draft_reply.body);
    const formatted = formatEmailBody(result.draft_reply.body, {
      companyName: company?.name || 'Prospect',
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
      to: primaryContact?.email || '',
      subject: result.draft_reply.subject,
      body: formatted,
    });
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div className="tool-pane">
      <div className="decision-panel-head">
        <div>
          <span className="kicker">
            <MailCheck size={12} /> AI TOOL · INBOUND REPLY CLASSIFIER + AUTO-FOLLOW-UP
          </span>
          <h3 className="card-title" style={{ marginTop: 2 }}>
            Classify Prospect Reply &amp; Draft ACES Mail Response
          </h3>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={classifying || !hasGeminiKey || !replyText.trim() || !companyId}
          onClick={handleClassify}
        >
          {classifying ? (
            <>
              <RefreshCw size={13} className="spin" /> Classifying…
            </>
          ) : (
            <>
              <Sparkles size={13} /> Classify &amp; Draft Reply
            </>
          )}
        </button>
      </div>

      {!hasGeminiKey && (
        <div className="banner banner-warn" style={{ marginTop: 10 }}>
          <span>
            Add a Gemini API key in <strong>Team &amp; Settings</strong> to classify inbound
            replies with <span className="mono">gemini-decision-1</span> and draft responses with{' '}
            <span className="mono">gemini-4-hydrogen</span>.
          </span>
        </div>
      )}

      {error && (
        <div className="banner banner-danger" style={{ marginTop: 10 }}>
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
        {!fixedCompanyId && (
          <div className="field">
            <label>Company</label>
            <select
              className="select"
              value={selectedCompanyId}
              onChange={(e) => {
                setSelectedCompanyId(e.target.value);
                setResult(null);
              }}
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.domain ? `(${c.domain})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="field">
          <label>Paste Inbound Prospect Reply</label>
          <textarea
            className="textarea"
            style={{ minHeight: 82 }}
            placeholder={`Paste the reply email or message from ${company?.name || 'the prospect'}…`}
            value={replyText}
            disabled={classifying}
            onChange={(e) => setReplyText(e.target.value)}
          />
        </div>
      </div>

      {result && (
        <div className="decision-results">
          <div className="decision-summary-row">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span
                className={`pill ${
                  result.reply_status === 'meeting_booked' || result.reply_status === 'positive'
                    ? 'pill-ok'
                    : result.reply_status === 'objection'
                      ? 'pill-warn'
                      : 'pill-blue'
                }`}
              >
                {REPLY_LABEL[result.reply_status]} · {pct(result.reply_status_confidence)} conf
              </span>
              <span className="pill">
                Stage → <strong>{STAGE_LABEL_MAP[result.recommended_stage]}</strong> (
                {pct(result.stage_confidence)})
              </span>
              <span className="pill">
                Same-day urgency:{' '}
                <strong className="mono">{pct(result.needs_urgent_reply.probability)}</strong>
              </span>
            </div>
            <p style={{ margin: '7px 0 0', fontSize: 12.5, color: 'var(--ink-2)' }}>
              {result.summary}
            </p>
            <p style={{ margin: '3px 0 0', fontSize: 11.5, color: 'var(--muted)' }}>
              Next action: <strong>{result.suggested_next_action}</strong> (in{' '}
              {result.suggested_next_action_days}d)
            </p>
          </div>

          <div className="decision-subcard">
            <div className="decision-subcard-head">
              <span className="decision-subcard-title">Drafted ACES Mail Reply</span>
              <span className="mono decision-conf">{result.draft_reply.subject}</span>
            </div>
            <pre className="tool-email-preview">{result.draft_reply.body}</pre>
          </div>

          <div className="decision-footer">
            <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
              {result.decision_model} ({result.usage.decision_input_tokens} in /{' '}
              {result.usage.decision_output_tokens} out) + {result.draft_model}
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {onApplyClassification && (
                <button
                  type="button"
                  className="btn btn-ok btn-sm"
                  disabled={applying || applied}
                  onClick={handleApply}
                >
                  <CheckCircle2 size={13} />{' '}
                  {applied ? 'Status & Stage Applied' : applying ? 'Applying…' : 'Apply Status & Stage'}
                </button>
              )}
              {onOpenComposerWithDraft && companyId && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    onOpenComposerWithDraft(companyId, companyOpps[0]?.id, {
                      channel: 'email',
                      subject: result.draft_reply.subject,
                      body: result.draft_reply.body,
                      pitchSummary: result.draft_reply.pitch_summary,
                    })
                  }
                >
                  <Send size={13} /> Log in Composer
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleOpenGmailReply}
              >
                <ExternalLink size={13} /> Open in ACES Mail
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
