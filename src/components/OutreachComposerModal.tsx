'use client';

import React, { useMemo, useState } from 'react';
import { Copy, ExternalLink, Send, Sparkles, X } from 'lucide-react';
import AcesLoader from './AcesLoader';
import {
  addDaysIsoDate,
  buildGmailComposeUrl,
  fillTemplateVars,
  OUTREACH_CHANNELS,
  REPLY_STATUSES,
  ROLE_LABELS,
  SERVICE_LINES,
} from '@/lib/constants';
import type {
  Company,
  Contact,
  Opportunity,
  OutreachChannel,
  OutreachTemplate,
  OutreachTone,
  ReplyStatus,
  TemplateServiceLine,
  TeamMember,
} from '@/lib/types';

interface OutreachComposerModalProps {
  open: boolean;
  onClose: () => void;
  currentUser: TeamMember;
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  templates: OutreachTemplate[];
  hasGeminiKey: boolean;
  initialCompanyId?: string;
  initialOpportunityId?: string;
  initialDraft?: {
    channel?: OutreachChannel;
    subject?: string;
    body?: string;
    pitchSummary?: string;
    serviceLine?: TemplateServiceLine;
  };
  onSaveOutreach: (payload: Record<string, unknown>) => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export default function OutreachComposerModal({
  open,
  onClose,
  currentUser,
  team,
  companies,
  contacts,
  opportunities,
  templates,
  hasGeminiKey,
  initialCompanyId,
  initialOpportunityId,
  initialDraft,
  onSaveOutreach,
  onToast,
}: OutreachComposerModalProps) {
  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const defaultCompanyId = initialCompanyId || companies[0]?.id || '';
  const defaultContacts = contacts.filter((c) => c.company_id === defaultCompanyId);
  const defaultPrimaryContact =
    defaultContacts.find((c) => c.is_primary) || defaultContacts[0];
  const defaultCompany = companies.find((c) => c.id === defaultCompanyId);

  const [companyId, setCompanyId] = useState(defaultCompanyId);
  const [opportunityId, setOpportunityId] = useState(initialOpportunityId || '');
  const [contactId, setContactId] = useState(defaultPrimaryContact?.id || '');
  const [assignedToId, setAssignedToId] = useState(currentUser.id);
  const [channel, setChannel] = useState<OutreachChannel>(initialDraft?.channel || 'email');
  const [serviceLine, setServiceLine] = useState<TemplateServiceLine>(
    initialDraft?.serviceLine || defaultCompany?.service_fit[0] || 'annotation_data'
  );
  const [tone, setTone] = useState<OutreachTone>('founder_pitch');
  const [templateId, setTemplateId] = useState('');
  const [extraInstructions, setExtraInstructions] = useState('');
  const [subject, setSubject] = useState(initialDraft?.subject || '');
  const [body, setBody] = useState(initialDraft?.body || '');
  const [pitchSummary, setPitchSummary] = useState(initialDraft?.pitchSummary || '');
  const [replied, setReplied] = useState(false);
  const [replyStatus, setReplyStatus] = useState<ReplyStatus>('awaiting');
  const [outcome, setOutcome] = useState('');
  const [advanceStage, setAdvanceStage] = useState(true);
  const [nextAction, setNextAction] = useState('Follow up if no reply');
  const [nextActionDate, setNextActionDate] = useState(addDaysIsoDate(3));
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const company = useMemo(() => companies.find((c) => c.id === companyId), [companies, companyId]);
  const companyContacts = useMemo(
    () => contacts.filter((c) => c.company_id === companyId),
    [contacts, companyId]
  );
  const companyOpps = useMemo(
    () => opportunities.filter((o) => o.company_id === companyId),
    [opportunities, companyId]
  );
  const selectedContact = useMemo(
    () => companyContacts.find((c) => c.id === contactId),
    [companyContacts, contactId]
  );

  if (!open) return null;

  function applyTemplate(tplId: string) {
    setTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl || !company) return;
    const teamAddressee = /\bteam$/i.test(company.name.trim())
      ? company.name.trim()
      : `${company.name.trim()} team`;
    const vars = {
      company_name: company.name,
      contact_name: teamAddressee,
      buying_signal: company.buying_signal || 'your recent AI initiative',
      sender_name: currentUser.full_name,
    };
    setChannel(tpl.channel);
    setServiceLine(tpl.service_line);
    setSubject(fillTemplateVars(tpl.subject_template || '', vars));
    setBody(fillTemplateVars(tpl.body_template, vars));
    setPitchSummary(`Used template "${tpl.name}" for ${company.name}`);
  }

  async function handleGenerateGemini() {
    if (!company) {
      setError('Select a company first.');
      return;
    }
    setError('');
    setGenerating(true);
    try {
      const res = await fetch('/api/ai/generate-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: company.id,
          contact_id: contactId || undefined,
          service_line: serviceLine,
          channel,
          tone,
          template_id: templateId || undefined,
          extra_instructions: extraInstructions.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Gemini generation failed.');
        return;
      }
      setSubject(json.generated.subject || '');
      setBody(json.generated.body || '');
      setPitchSummary(json.generated.pitch_summary || '');
      onToast(`Drafted tailored ${channel} pitch with Gemini (${json.model})`);
    } catch {
      setError('Network error while contacting Gemini.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleCopy() {
    const combined = subject ? `Subject: ${subject}\n\n${body}` : body;
    await navigator.clipboard.writeText(combined);
    onToast('Copied message to clipboard.');
  }

  function handleOpenGmail() {
    const to = selectedContact?.email || '';
    const href = buildGmailComposeUrl({ to, subject, body });
    window.open(href, '_blank', 'noopener,noreferrer');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!companyId) {
      setError('Company is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSaveOutreach({
        company_id: companyId,
        opportunity_id: opportunityId || null,
        contact_id: contactId || null,
        logged_by: canAssign ? assignedToId || null : currentUser.id,
        channel,
        subject: subject.trim(),
        body: body.trim(),
        pitch_summary:
          pitchSummary.trim() || subject.trim() || `Outreach via ${channel}`,
        template_id: templateId || null,
        replied,
        reply_status: replied ? (replyStatus === 'awaiting' ? 'positive' : replyStatus) : replyStatus,
        outcome: outcome.trim(),
        advance_opportunity_stage: advanceStage,
        next_action: opportunityId ? nextAction.trim() : undefined,
        next_action_date: opportunityId ? nextActionDate : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log outreach.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="kicker">
              <Sparkles size={13} /> GEMINI AI OUTREACH &amp; LOGGING
            </p>
            <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
              Draft &amp; record outreach
            </h3>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-body">
            {error && <div className="banner banner-danger">{error}</div>}
            {!hasGeminiKey && (
              <div className="banner banner-warn">
                <span>
                  Gemini API key is not set yet. You can still use saved templates &amp; log
                  outreach now, or add a Gemini key in <strong>Team &amp; Settings</strong> to enable
                  AI drafting.
                </span>
              </div>
            )}

            <div className="form-grid">
              <div className="field">
                <label>Company *</label>
                <select
                  className="select"
                  value={companyId}
                  onChange={(e) => {
                    const nextCid = e.target.value;
                    setCompanyId(nextCid);
                    setOpportunityId('');
                    const cContacts = contacts.filter((c) => c.company_id === nextCid);
                    setContactId(cContacts[0]?.id || '');
                  }}
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label>Contact</label>
                <select
                  className="select"
                  value={contactId}
                  onChange={(e) => setContactId(e.target.value)}
                >
                  <option value="">General / Unspecified</option>
                  {companyContacts.map((ct) => (
                    <option key={ct.id} value={ct.id}>
                      {ct.full_name} {ct.email ? `(${ct.email})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label>Linked Opportunity</label>
                <select
                  className="select"
                  value={opportunityId}
                  onChange={(e) => setOpportunityId(e.target.value)}
                >
                  <option value="">None / General account touch</option>
                  {companyOpps.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label>Assigned To (Employee / Manager / Admin)</label>
                <select
                  className="select"
                  disabled={!canAssign}
                  value={assignedToId}
                  onChange={(e) => setAssignedToId(e.target.value)}
                >
                  {team
                    .filter((m) => m.active)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name} ({ROLE_LABELS[m.role]})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            {company?.buying_signal && (
              <div className="banner" style={{ padding: '10px 13px', fontSize: 12.5 }}>
                <span>
                  <strong>Buying Signal:</strong> {company.buying_signal}
                </span>
              </div>
            )}

            {/* Gemini AI Generation Controls */}
            <div
              style={{
                padding: 14,
                borderRadius: 12,
                background: 'var(--blue-tint)',
                border: '1px solid var(--line-2)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div className="form-grid-3">
                <div className="field">
                  <label>Channel</label>
                  <select
                    className="select"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as OutreachChannel)}
                  >
                    {OUTREACH_CHANNELS.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>ACES Service Line</label>
                  <select
                    className="select"
                    value={serviceLine}
                    onChange={(e) => setServiceLine(e.target.value as TemplateServiceLine)}
                  >
                    {SERVICE_LINES.map((sl) => (
                      <option key={sl.id} value={sl.id}>
                        {sl.label}
                      </option>
                    ))}
                    <option value="general">General / Multi-Service</option>
                  </select>
                </div>

                <div className="field">
                  <label>Saved Template (optional)</label>
                  <select
                    className="select"
                    value={templateId}
                    onChange={(e) => applyTemplate(e.target.value)}
                  >
                    <option value="">None — draft fresh</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.channel})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  className="select"
                  style={{ width: 175 }}
                  value={tone}
                  onChange={(e) => setTone(e.target.value as OutreachTone)}
                >
                  <option value="founder_pitch">Tone: Founder Pitch</option>
                  <option value="concise">Tone: Concise</option>
                  <option value="executive">Tone: Executive</option>
                  <option value="technical">Tone: Technical</option>
                  <option value="warm">Tone: Warm</option>
                </select>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 200 }}
                  placeholder={
                    tone === 'founder_pitch'
                      ? 'One specific detail you noticed in their work (e.g. Tagalog demo delivery, robotics video)'
                      : 'Optional Gemini angle (e.g. emphasize 50-sample pilot & Manila QA leads)'
                  }
                  value={extraInstructions}
                  onChange={(e) => setExtraInstructions(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={generating}
                  onClick={handleGenerateGemini}
                >
                  <Sparkles size={14} /> {generating ? 'Generating…' : 'Generate with Gemini'}
                </button>
              </div>
              {generating && (
                <div style={{ marginTop: 12 }}>
                  <AcesLoader
                    variant="compact"
                    title="Gemini is drafting your tailored pitch…"
                    estimatedMs={4500}
                    steps={[
                      'Reading company buying signal & ACES service fit…',
                      'Matching tone & pilot offer angle…',
                      'Writing ready-to-send subject & body…',
                    ]}
                  />
                </div>
              )}
            </div>

            <div className="field">
              <label>Subject / Pitch Headline</label>
              <input
                className="input"
                placeholder="e.g. Tagalog speech 50-sample calibration pilot"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>

            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label>Message Body</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!body}
                    onClick={handleCopy}
                  >
                    <Copy size={13} /> Copy
                  </button>
                  {(channel === 'email' || channel === 'meeting') && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={!body}
                      onClick={handleOpenGmail}
                    >
                      <ExternalLink size={13} /> Open in Gmail
                    </button>
                  )}
                </div>
              </div>
              <textarea
                className="textarea"
                style={{ minHeight: 150 }}
                placeholder="Write or generate your message here…"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>

            <div className="form-grid">
              <div className="field">
                <label>Timeline Summary (What was pitched)</label>
                <input
                  className="input"
                  placeholder="Short 1-line summary for team timeline"
                  value={pitchSummary}
                  onChange={(e) => setPitchSummary(e.target.value)}
                />
              </div>

              <div className="field">
                <label>Reply Status</label>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <select
                    className="select"
                    value={replyStatus}
                    onChange={(e) => {
                      const val = e.target.value as ReplyStatus;
                      setReplyStatus(val);
                      setReplied(val !== 'awaiting' && val !== 'no_response');
                    }}
                  >
                    {REPLY_STATUSES.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field col-span-2">
                <label>Outcome / What was agreed (optional)</label>
                <input
                  className="input"
                  placeholder="e.g. Requested 50-sample pricing & sample rubric by Thursday"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                />
              </div>
            </div>

            {opportunityId && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--paper)',
                  border: '1px solid var(--line)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={advanceStage}
                    onChange={(e) => setAdvanceStage(e.target.checked)}
                  />
                  Move linked opportunity from New/Qualified → Contacted automatically
                </label>
                <div className="form-grid">
                  <div className="field">
                    <label>Update Opportunity Next Action</label>
                    <input
                      className="input"
                      value={nextAction}
                      onChange={(e) => setNextAction(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Follow-up Date</label>
                    <input
                      type="date"
                      className="input"
                      value={nextActionDate}
                      onChange={(e) => setNextActionDate(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Send size={14} /> {saving ? 'Logging…' : 'Log to Outreach History'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
