'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Mail,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import ContactFinderPanel from './ContactFinderPanel';
import {
  addDaysIsoDate,
  buildGmailComposeUrl,
  fillTemplateVars,
  OUTREACH_CHANNELS,
  REPLY_STATUSES,
  ROLE_LABELS,
  SERVICE_LINES,
  todayIsoDate,
} from '@/lib/constants';
import {
  ACES_WEBSITE_DISPLAY,
  ACES_WEBSITE_URL,
  copyRichEmailToClipboard,
  formatEmailBody,
} from '@/lib/email-format';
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

interface SavedFooterPreset {
  id: string;
  label: string;
  senderName: string;
  senderTitle: string;
  senderCompany: string;
  websiteUrl: string;
  extraLine: string;
}

const LAST_FROM_EMAIL_KEY = 'aces_last_sent_from_email';
const CUSTOM_FOOTERS_KEY = 'aces_custom_email_footers';

function loadLastFromEmail(fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  try {
    return window.localStorage.getItem(LAST_FROM_EMAIL_KEY) || fallback;
  } catch {
    return fallback;
  }
}

function loadSavedFooterPresets(): SavedFooterPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_FOOTERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedFooterPreset[]) : [];
  } catch {
    return [];
  }
}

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
  initialContactId?: string;
  initialExternalMode?: boolean;
  initialDraft?: {
    channel?: OutreachChannel;
    subject?: string;
    body?: string;
    pitchSummary?: string;
    serviceLine?: TemplateServiceLine;
  };
  onSaveOutreach: (payload: Record<string, unknown>) => Promise<void>;
  onCreateContact?: (payload: Partial<Contact>) => Promise<Contact | void>;
  onUpdateContact?: (id: string, patch: Partial<Contact>) => Promise<Contact | void>;
  onUpdateCompany?: (id: string, patch: Partial<Company>) => Promise<void>;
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
  initialContactId,
  initialExternalMode = false,
  initialDraft,
  onSaveOutreach,
  onCreateContact,
  onUpdateContact,
  onUpdateCompany,
  onToast,
}: OutreachComposerModalProps) {
  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const defaultCompanyId = initialCompanyId || companies[0]?.id || '';
  const defaultContacts = contacts.filter((c) => c.company_id === defaultCompanyId);
  const defaultPrimaryContact =
    defaultContacts.find((c) => c.is_primary) || defaultContacts[0];
  const defaultCompany = companies.find((c) => c.id === defaultCompanyId);

  // External outreach (outside website) tracking mode
  const [externalMode, setExternalMode] = useState(initialExternalMode);
  const [externalCompanyName, setExternalCompanyName] = useState('');
  const [externalWebsite, setExternalWebsite] = useState('');
  const [externalContactName, setExternalContactName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [externalSource, setExternalSource] = useState('Personal Gmail');
  const [sentDate, setSentDate] = useState(todayIsoDate());

  // Email sender tracking ("What email address we used to send")
  const [sentFromEmail, setSentFromEmail] = useState(() =>
    loadLastFromEmail(currentUser.email || '')
  );

  // Standard CRM linking
  const [companyId, setCompanyId] = useState(defaultCompanyId);
  const [opportunityId, setOpportunityId] = useState(initialOpportunityId || '');
  const [contactId, setContactId] = useState(initialContactId || defaultPrimaryContact?.id || '');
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

  // Modifiable email footer for Joshua, teammates, or any other person
  const [includeLogoFooter, setIncludeLogoFooter] = useState(true);
  const [editingFooter, setEditingFooter] = useState(false);
  const [footerPresetId, setFooterPresetId] = useState('founder');
  const [footerSenderName, setFooterSenderName] = useState('Joshua Dela Cruz');
  const [footerSenderTitle, setFooterSenderTitle] = useState('Founder');
  const [footerSenderCompany, setFooterSenderCompany] = useState('ACES Intelligence');
  const [footerWebsiteUrl, setFooterWebsiteUrl] = useState(ACES_WEBSITE_URL);
  const [footerExtraLine, setFooterExtraLine] = useState('');
  const [customPresets, setCustomPresets] = useState<SavedFooterPreset[]>(() =>
    loadSavedFooterPresets()
  );

  const [replied, setReplied] = useState(false);
  const [replyStatus, setReplyStatus] = useState<ReplyStatus>('awaiting');
  const [outcome, setOutcome] = useState('');
  const [advanceStage, setAdvanceStage] = useState(true);
  const [nextAction, setNextAction] = useState('Follow up if no reply');
  const [nextActionDate, setNextActionDate] = useState(addDaysIsoDate(3));
  const [generating, setGenerating] = useState(false);
  const [rephrasing, setRephrasing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const activeTeam = useMemo(() => team.filter((m) => m.active), [team]);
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

  const senderEmailSuggestions = useMemo(() => {
    const set = new Set<string>();
    if (currentUser.email) set.add(currentUser.email.toLowerCase());
    for (const m of activeTeam) {
      if (m.email) set.add(m.email.toLowerCase());
    }
    set.add('joshua@acesintelligence.xyz');
    set.add('partnerships@acesintelligence.xyz');
    set.add('hello@acesintelligence.xyz');
    return Array.from(set);
  }, [activeTeam, currentUser.email]);

  if (!open) return null;

  const activeCompanyName = externalMode
    ? externalCompanyName.trim() || 'Prospect'
    : company?.name || 'Prospect';

  const logoAbsoluteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/aces-email-logo.png`
      : 'https://leads.acesintelligence.xyz/aces-email-logo.png';

  const footerWebsiteDisplay = (footerWebsiteUrl || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');

  function getFooterOptions() {
    return {
      senderName: footerSenderName.trim() || currentUser.full_name,
      senderTitle: footerSenderTitle.trim(),
      senderCompany: footerSenderCompany.trim() || 'ACES Intelligence',
      websiteUrl: footerWebsiteUrl.trim(),
      extraLine: footerExtraLine.trim(),
      includeFooter: includeLogoFooter,
    };
  }

  function applyFooterPreset(presetKey: string) {
    setFooterPresetId(presetKey);
    if (presetKey === 'founder') {
      setFooterSenderName('Joshua Dela Cruz');
      setFooterSenderTitle('Founder');
      setFooterSenderCompany('ACES Intelligence');
      setFooterWebsiteUrl(ACES_WEBSITE_URL);
      setFooterExtraLine('');
      return;
    }
    if (presetKey === 'custom') {
      setEditingFooter(true);
      return;
    }
    if (presetKey.startsWith('team:')) {
      const tmId = presetKey.slice(5);
      const tm = activeTeam.find((m) => m.id === tmId);
      if (tm) {
        setFooterSenderName(tm.full_name);
        setFooterSenderTitle(tm.title || ROLE_LABELS[tm.role]);
        setFooterSenderCompany('ACES Intelligence');
        setFooterWebsiteUrl(ACES_WEBSITE_URL);
        setFooterExtraLine(tm.email || '');
        if (tm.email) setSentFromEmail(tm.email);
      }
      return;
    }
    if (presetKey.startsWith('saved:')) {
      const id = presetKey.slice(6);
      const found = customPresets.find((p) => p.id === id);
      if (found) {
        setFooterSenderName(found.senderName);
        setFooterSenderTitle(found.senderTitle);
        setFooterSenderCompany(found.senderCompany);
        setFooterWebsiteUrl(found.websiteUrl);
        setFooterExtraLine(found.extraLine);
      }
    }
  }

  function handleSaveCustomFooterPreset() {
    const name = footerSenderName.trim();
    if (!name) {
      onToast('Enter a sender name before saving a footer preset.', true);
      return;
    }
    const preset: SavedFooterPreset = {
      id: `custom-${Date.now()}`,
      label: `${name}${footerSenderTitle.trim() ? ` (${footerSenderTitle.trim()})` : ''}`,
      senderName: name,
      senderTitle: footerSenderTitle.trim(),
      senderCompany: footerSenderCompany.trim() || 'ACES Intelligence',
      websiteUrl: footerWebsiteUrl.trim(),
      extraLine: footerExtraLine.trim(),
    };
    const next = [preset, ...customPresets.filter((p) => p.senderName !== name)].slice(0, 12);
    setCustomPresets(next);
    setFooterPresetId(`saved:${preset.id}`);
    try {
      window.localStorage.setItem(CUSTOM_FOOTERS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage failure
    }
    onToast(`Saved email footer preset for ${name}.`);
  }

  const activeRecipientName = externalMode
    ? externalContactName.trim()
    : selectedContact?.full_name || '';

  function applyTemplate(tplId: string) {
    setTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    const teamAddressee = /\bteam$/i.test(activeCompanyName)
      ? activeCompanyName
      : `${activeCompanyName} team`;
    const vars = {
      company_name: activeCompanyName,
      contact_name: activeRecipientName || teamAddressee,
      buying_signal: company?.buying_signal || 'your recent AI initiative',
      sender_name: footerSenderName,
    };
    setChannel(tpl.channel);
    setServiceLine(tpl.service_line);
    setSubject(fillTemplateVars(tpl.subject_template || '', vars));
    const filled = fillTemplateVars(tpl.body_template, vars);
    setBody(
      formatEmailBody(filled, {
        companyName: activeCompanyName,
        recipientName: activeRecipientName,
        channel: tpl.channel,
        ...getFooterOptions(),
      })
    );
    setPitchSummary(`Used template "${tpl.name}" for ${activeCompanyName}`);
  }

  async function handleGenerateGemini() {
    if (!externalMode && !company) {
      setError('Select a company first.');
      return;
    }
    if (externalMode && !externalCompanyName.trim()) {
      setError('Enter the external company name first.');
      return;
    }
    const isRegenerate = Boolean(body.trim());
    setError('');
    setGenerating(true);
    try {
      const res = await fetch('/api/ai/generate-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: externalMode ? undefined : company?.id,
          company_name: activeCompanyName,
          website: externalMode ? externalWebsite.trim() : company?.website,
          contact_id: externalMode ? undefined : contactId || undefined,
          contact_name: activeRecipientName || undefined,
          contact_role: externalMode ? undefined : selectedContact?.role || undefined,
          service_line: serviceLine,
          channel,
          tone,
          template_id: templateId || undefined,
          extra_instructions: extraInstructions.trim() || undefined,
          previous_subject: isRegenerate ? subject.trim() || undefined : undefined,
          previous_body: isRegenerate ? body.trim() : undefined,
          is_regenerate: isRegenerate,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Gemini generation failed.');
        return;
      }
      setSubject(json.generated.subject || '');
      const formatted = formatEmailBody(json.generated.body || '', {
        companyName: activeCompanyName,
        recipientName: activeRecipientName,
        channel,
        ...getFooterOptions(),
      });
      setBody(formatted);
      setPitchSummary(json.generated.pitch_summary || '');
      onToast(
        isRegenerate
          ? `Regenerated ${channel} draft in Joshua's voice (${json.model})`
          : `Drafted ${channel} pitch in Joshua's voice (${json.model})`
      );
    } catch {
      setError('Network error while contacting Gemini.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleRephraseGemini() {
    if (!body.trim()) {
      setError('Type your personalized email in Message Body first, then click Rephrase My Draft.');
      return;
    }
    setError('');
    setRephrasing(true);
    try {
      const res = await fetch('/api/ai/rephrase-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: externalMode ? undefined : company?.id,
          company_name: activeCompanyName,
          contact_id: externalMode ? undefined : contactId || undefined,
          contact_name: activeRecipientName || undefined,
          contact_role: externalMode ? undefined : selectedContact?.role || undefined,
          draft_subject: subject.trim() || undefined,
          draft_body: body,
          service_line: serviceLine,
          channel,
          tone,
          extra_instructions: extraInstructions.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Gemini rephrase failed.');
        return;
      }
      if (json.generated.subject) setSubject(json.generated.subject);
      const formatted = formatEmailBody(json.generated.body || body, {
        companyName: activeCompanyName,
        recipientName: activeRecipientName,
        channel,
        ...getFooterOptions(),
      });
      setBody(formatted);
      if (json.generated.pitch_summary) setPitchSummary(json.generated.pitch_summary);
      onToast(`Revised & formatted your draft in Joshua's voice (${json.model})`);
    } catch {
      setError('Network error while rephrasing draft.');
    } finally {
      setRephrasing(false);
    }
  }

  function handleFormatLocally() {
    if (!body.trim()) return;
    setBody(
      formatEmailBody(body, {
        companyName: activeCompanyName,
        recipientName: activeRecipientName,
        channel,
        ...getFooterOptions(),
      })
    );
    onToast('Formatted line breaks and updated email footer.');
  }

  async function handleCopy() {
    const isEmail = channel === 'email' || channel === 'meeting';
    const footerOpts = getFooterOptions();
    if (isEmail && includeLogoFooter) {
      const formatted = formatEmailBody(body, {
        companyName: activeCompanyName,
        recipientName: activeRecipientName,
        channel,
        ...footerOpts,
      });
      const { richCopied } = await copyRichEmailToClipboard({
        plainBody: formatted,
        senderName: footerOpts.senderName,
        senderTitle: footerOpts.senderTitle,
        senderCompany: footerOpts.senderCompany,
        websiteUrl: footerOpts.websiteUrl,
        extraLine: footerOpts.extraLine,
        logoUrl: logoAbsoluteUrl,
        includeLogoFooter: true,
      });
      onToast(
        richCopied
          ? `Copied rich email with ${footerOpts.senderName}'s logo footer — paste directly into Gmail!`
          : 'Copied formatted email to clipboard.'
      );
      return;
    }
    const combined = subject ? `Subject: ${subject}\n\n${body}` : body;
    await navigator.clipboard.writeText(combined);
    onToast('Copied message to clipboard.');
  }

  async function handleOpenGmail() {
    const to = externalMode ? recipientEmail.trim() : selectedContact?.email || '';
    const footerOpts = getFooterOptions();
    const formatted = formatEmailBody(body, {
      companyName: activeCompanyName,
      recipientName: activeRecipientName,
      channel,
      ...footerOpts,
    });
    if (formatted && formatted !== body) {
      setBody(formatted);
    }
    if (includeLogoFooter && formatted) {
      try {
        const { richCopied } = await copyRichEmailToClipboard({
          plainBody: formatted,
          senderName: footerOpts.senderName,
          senderTitle: footerOpts.senderTitle,
          senderCompany: footerOpts.senderCompany,
          websiteUrl: footerOpts.websiteUrl,
          extraLine: footerOpts.extraLine,
          logoUrl: logoAbsoluteUrl,
          includeLogoFooter: true,
        });
        if (richCopied) {
          onToast(
            'Opened Gmail & copied rich logo signature — press Ctrl/Cmd+V in Gmail to include the logo!'
          );
        }
      } catch {
        // Ignore clipboard denial; still open Gmail compose URL below
      }
    }
    const href = buildGmailComposeUrl({ to, subject, body: formatted || body });
    window.open(href, '_blank', 'noopener,noreferrer');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!externalMode && !companyId) {
      setError('Select a CRM company or switch to External Outreach mode.');
      return;
    }
    if (externalMode && !externalCompanyName.trim()) {
      setError('Enter the external company or lead name to track this outreach.');
      return;
    }

    if (sentFromEmail.trim()) {
      try {
        window.localStorage.setItem(LAST_FROM_EMAIL_KEY, sentFromEmail.trim().toLowerCase());
      } catch {
        // ignore
      }
    }

    setSaving(true);
    setError('');
    try {
      const sentIso = sentDate
        ? new Date(`${sentDate}T12:00:00`).toISOString()
        : new Date().toISOString();

      await onSaveOutreach({
        company_id: externalMode ? undefined : companyId,
        external_company_name: externalMode ? externalCompanyName.trim() : undefined,
        external_website: externalMode ? externalWebsite.trim() : undefined,
        external_contact_name: externalMode ? externalContactName.trim() : undefined,
        opportunity_id: externalMode ? null : opportunityId || null,
        contact_id: externalMode ? null : contactId || null,
        logged_by: canAssign ? assignedToId || null : currentUser.id,
        channel,
        subject: subject.trim(),
        body: body.trim(),
        pitch_summary:
          pitchSummary.trim() ||
          subject.trim() ||
          `${externalMode ? 'External outreach' : 'Outreach'} via ${channel}`,
        template_id: templateId || null,
        replied,
        reply_status: replied
          ? replyStatus === 'awaiting'
            ? 'positive'
            : replyStatus
          : replyStatus,
        outcome: outcome.trim(),
        sent_at: externalMode ? sentIso : undefined,
        sent_from_email: sentFromEmail.trim().toLowerCase(),
        recipient_email: externalMode
          ? recipientEmail.trim().toLowerCase()
          : (selectedContact?.email || '').trim().toLowerCase(),
        is_external: externalMode,
        external_source: externalMode ? externalSource.trim() : '',
        advance_opportunity_stage: externalMode ? false : advanceStage,
        next_action: !externalMode && opportunityId ? nextAction.trim() : undefined,
        next_action_date: !externalMode && opportunityId ? nextActionDate : undefined,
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
              <Sparkles size={13} />{' '}
              {externalMode ? 'EXTERNAL OUTREACH TRACKING' : 'GEMINI AI OUTREACH & LOGGING'}
            </p>
            <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
              {externalMode
                ? 'Log outreach sent outside the website'
                : 'Draft & record outreach'}
            </h3>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-body">
            {error && <div className="banner banner-danger">{error}</div>}

            {/* Mode Switcher: CRM Company vs External Outreach (Outside Website) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div className="tabs">
                <button
                  type="button"
                  className={`tab-btn ${!externalMode ? 'active' : ''}`}
                  onClick={() => setExternalMode(false)}
                >
                  CRM Company
                </button>
                <button
                  type="button"
                  className={`tab-btn ${externalMode ? 'active' : ''}`}
                  onClick={() => setExternalMode(true)}
                >
                  <Globe size={13} style={{ marginRight: 4, verticalAlign: '-2px' }} />
                  External Outreach (Outside Website)
                </button>
              </div>
              <span className="muted" style={{ fontSize: 12 }}>
                {externalMode
                  ? 'Logs outreach sent outside the app & auto-tracks the company in CRM.'
                  : 'Select a company in your pipeline to draft & log.'}
              </span>
            </div>

            {!hasGeminiKey && !externalMode && (
              <div className="banner banner-warn">
                <span>
                  Gemini API key is not set yet. You can still use saved templates &amp; log
                  outreach now, or add a Gemini key in <strong>Team &amp; Settings</strong> to enable
                  AI drafting.
                </span>
              </div>
            )}

            {externalMode ? (
              <div className="form-grid">
                <div className="field">
                  <label>External Company / Lead Name *</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g. Nova Robotics Labs"
                    value={externalCompanyName}
                    onChange={(e) => setExternalCompanyName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Company Website (optional)</label>
                  <input
                    className="input"
                    placeholder="https://novarobotics.ai"
                    value={externalWebsite}
                    onChange={(e) => setExternalWebsite(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Contact Person (optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. Alex Rivera (CTO)"
                    value={externalContactName}
                    onChange={(e) => setExternalContactName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Recipient Email (optional)</label>
                  <input
                    type="email"
                    className="input"
                    placeholder="alex@novarobotics.ai"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Where was outreach sent? (External Source)</label>
                  <select
                    className="select"
                    value={externalSource}
                    onChange={(e) => setExternalSource(e.target.value)}
                  >
                    <option value="Personal Gmail">Personal / Work Gmail</option>
                    <option value="LinkedIn App">LinkedIn DM / InMail</option>
                    <option value="Company Contact Form">Company Website Contact Form</option>
                    <option value="WhatsApp / Telegram">WhatsApp / Telegram</option>
                    <option value="Event / Warm Intro">Event / Warm Referral</option>
                    <option value="Other External">Other External Platform</option>
                  </select>
                </div>
                <div className="field">
                  <label>Date Sent</label>
                  <input
                    type="date"
                    className="input"
                    value={sentDate}
                    onChange={(e) => setSentDate(e.target.value)}
                  />
                </div>
              </div>
            ) : (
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
                    {activeTeam.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name} ({ROLE_LABELS[m.role]})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Email Tracking: Which email address we used to send the outreach */}
            <div className="email-tracking-bar">
              <div className="field" style={{ flex: 1, minWidth: 230 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Mail size={12} /> Sent From Email (Outreach Tracking)
                </label>
                <input
                  type="email"
                  list="aces-sender-email-list"
                  className="input"
                  placeholder="e.g. joshua@acesintelligence.xyz or partnerships@acesintelligence.xyz"
                  value={sentFromEmail}
                  onChange={(e) => setSentFromEmail(e.target.value)}
                />
                <datalist id="aces-sender-email-list">
                  {senderEmailSuggestions.map((em) => (
                    <option key={em} value={em} />
                  ))}
                </datalist>
              </div>
              <div className="muted" style={{ fontSize: 11.5, maxWidth: 270, lineHeight: 1.4 }}>
                Tracks which inbox was used to send this outreach so your team knows where replies
                will land.
              </div>
            </div>

            {!externalMode && company && (
              <ContactFinderPanel
                key={company.id}
                company={company}
                companyContacts={companyContacts}
                selectedContactId={contactId}
                hasGeminiKey={hasGeminiKey}
                compact
                onSelectContactId={(id) => setContactId(id)}
                onSelectChannel={(ch) => setChannel(ch)}
                onOpenContactFormWithDraft={async (url) => {
                  const formatted = body.trim()
                    ? formatEmailBody(body, {
                        companyName: company.name,
                        recipientName: activeRecipientName,
                        channel: 'email',
                        ...getFooterOptions(),
                      })
                    : '';
                  if (formatted) {
                    try {
                      await navigator.clipboard.writeText(
                        subject.trim() ? `Subject: ${subject.trim()}\n\n${formatted}` : formatted
                      );
                      onToast(
                        'Copied your drafted pitch and opened their contact form — paste it right in!'
                      );
                    } catch {
                      onToast('Opened contact form in a new tab.');
                    }
                  }
                  window.open(url, '_blank', 'noopener,noreferrer');
                }}
                onCreateContact={onCreateContact}
                onUpdateContact={onUpdateContact}
                onUpdateCompany={onUpdateCompany}
                onToast={onToast}
              />
            )}

            {!externalMode && company?.buying_signal && (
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
                    body.trim()
                      ? 'Revision instruction (e.g. "ask if they have an opening for a team", "make it warmer", "just ask if they have other projects")'
                      : 'Optional verified detail or note for Joshua (e.g. "saw their video annotator post", approved pilot details)'
                  }
                  value={extraInstructions}
                  onChange={(e) => setExtraInstructions(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={generating || rephrasing}
                  onClick={handleGenerateGemini}
                >
                  <Sparkles size={14} />{' '}
                  {generating
                    ? body.trim()
                      ? 'Regenerating…'
                      : 'Generating…'
                    : body.trim()
                      ? 'Regenerate with Gemini'
                      : 'Generate with Gemini'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={rephrasing || generating || !body.trim()}
                  onClick={handleRephraseGemini}
                  title="Type your own personalized draft in Message Body below, then click to polish & format it with Gemini"
                >
                  <Wand2 size={14} /> {rephrasing ? 'Rephrasing…' : 'Rephrase My Draft'}
                </button>
              </div>
              {(generating || rephrasing) && (
                <div style={{ marginTop: 12 }}>
                  <AcesLoader
                    variant="compact"
                    title={
                      rephrasing
                        ? 'Gemini is polishing & formatting your personalized draft…'
                        : 'Gemini is drafting your tailored pitch…'
                    }
                    estimatedMs={4500}
                    steps={
                      rephrasing
                        ? [
                            'Preserving every specific detail from your draft…',
                            'Matching tone & polishing sentence clarity…',
                            'Formatting paragraph breaks & email footer…',
                          ]
                        : [
                            'Reading company buying signal & ACES service fit…',
                            'Matching tone & pilot offer angle…',
                            'Formatting line breaks, subject & email footer…',
                          ]
                    }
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
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <label>Message Body</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={rephrasing || generating || !body.trim()}
                    onClick={handleRephraseGemini}
                    title="Rephrase your typed draft with Gemini in the selected tone"
                  >
                    <Wand2 size={13} /> {rephrasing ? 'Rephrasing…' : 'Rephrase My Draft'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!body.trim()}
                    onClick={handleFormatLocally}
                    title="Clean up line breaks and apply the active email footer"
                  >
                    <RefreshCw size={13} /> Format
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!body}
                    onClick={handleCopy}
                    title={
                      (channel === 'email' || channel === 'meeting') && includeLogoFooter
                        ? 'Copies rich HTML email with logo & website footer for pasting directly into Gmail'
                        : 'Copy message to clipboard'
                    }
                  >
                    <Copy size={13} />{' '}
                    {(channel === 'email' || channel === 'meeting') && includeLogoFooter
                      ? 'Copy Rich (Logo)'
                      : 'Copy'}
                  </button>
                  {(channel === 'email' || channel === 'meeting') && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={!body}
                      onClick={handleOpenGmail}
                      title="Opens Gmail compose with formatted paragraphs and copies the rich logo signature to your clipboard (Ctrl/Cmd+V in Gmail)"
                    >
                      <ExternalLink size={13} /> Open in Gmail
                    </button>
                  )}
                </div>
              </div>
              <textarea
                className="textarea"
                style={{ minHeight: 195, lineHeight: 1.6 }}
                placeholder="Write your own personalized draft here (then click 'Rephrase My Draft' to polish & format it with Gemini), or click 'Generate with Gemini' above…"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>

            {/* Modifiable Branded Email Footer (for Joshua, teammates, or any other person) */}
            {(channel === 'email' || channel === 'meeting') && (
              <div className="email-footer-preview">
                <div className="email-footer-head">
                  <label className="email-footer-toggle">
                    <input
                      type="checkbox"
                      checked={includeLogoFooter}
                      onChange={(e) => setIncludeLogoFooter(e.target.checked)}
                    />
                    <span>Include logo &amp; website footer</span>
                  </label>

                  {includeLogoFooter && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <select
                        aria-label="Footer sender persona"
                        className="select"
                        style={{ width: 220, padding: '4px 8px', fontSize: 12 }}
                        value={footerPresetId}
                        onChange={(e) => applyFooterPreset(e.target.value)}
                      >
                        <option value="founder">Founder · Joshua Dela Cruz</option>
                        <optgroup label="ACES Team Members">
                          {activeTeam.map((tm) => (
                            <option key={tm.id} value={`team:${tm.id}`}>
                              {tm.full_name} ({tm.title || ROLE_LABELS[tm.role]})
                            </option>
                          ))}
                        </optgroup>
                        {customPresets.length > 0 && (
                          <optgroup label="Saved Custom Footers">
                            {customPresets.map((p) => (
                              <option key={p.id} value={`saved:${p.id}`}>
                                {p.label}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <option value="custom">+ Custom / Other Person…</option>
                      </select>

                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setEditingFooter((v) => !v)}
                      >
                        <Pencil size={12} /> {editingFooter ? 'Done Editing' : 'Modify Footer'}
                      </button>
                    </div>
                  )}
                </div>

                {includeLogoFooter && editingFooter && (
                  <div className="email-footer-editor">
                    <div className="form-grid">
                      <div className="field">
                        <label>Sender Name</label>
                        <input
                          className="input"
                          placeholder="e.g. Maria Santos"
                          value={footerSenderName}
                          onChange={(e) => {
                            setFooterSenderName(e.target.value);
                            setFooterPresetId('custom');
                          }}
                        />
                      </div>
                      <div className="field">
                        <label>Role / Title</label>
                        <input
                          className="input"
                          placeholder="e.g. Partnerships Lead"
                          value={footerSenderTitle}
                          onChange={(e) => {
                            setFooterSenderTitle(e.target.value);
                            setFooterPresetId('custom');
                          }}
                        />
                      </div>
                      <div className="field">
                        <label>Company / Organization</label>
                        <input
                          className="input"
                          placeholder="ACES Intelligence"
                          value={footerSenderCompany}
                          onChange={(e) => {
                            setFooterSenderCompany(e.target.value);
                            setFooterPresetId('custom');
                          }}
                        />
                      </div>
                      <div className="field">
                        <label>Website URL</label>
                        <input
                          className="input"
                          placeholder="https://acesintelligence.xyz"
                          value={footerWebsiteUrl}
                          onChange={(e) => {
                            setFooterWebsiteUrl(e.target.value);
                            setFooterPresetId('custom');
                          }}
                        />
                      </div>
                      <div className="field col-span-2">
                        <label>Extra Line (optional — email, phone, or calendar link)</label>
                        <input
                          className="input"
                          placeholder="e.g. maria@acesintelligence.xyz · +63 917 000 0000"
                          value={footerExtraLine}
                          onChange={(e) => {
                            setFooterExtraLine(e.target.value);
                            setFooterPresetId('custom');
                          }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleSaveCustomFooterPreset}
                      >
                        <UserPlus size={12} /> Save as Reusable Preset
                      </button>
                      {body.trim() && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={handleFormatLocally}
                        >
                          <Check size={12} /> Apply Footer to Message
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {includeLogoFooter && (
                  <>
                    <div className="email-footer-sig">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src="/aces-email-logo.png"
                        alt={footerSenderCompany || 'ACES Intelligence'}
                        width={54}
                        height={42}
                        className="email-footer-logo"
                      />
                      <div className="email-footer-meta">
                        <div className="email-footer-name">
                          {footerSenderName || 'ACES Intelligence Team'}
                        </div>
                        <div className="email-footer-title">
                          {footerSenderTitle
                            ? `${footerSenderTitle}, ${footerSenderCompany || 'ACES Intelligence'}`
                            : footerSenderCompany || 'ACES Intelligence'}
                        </div>
                        {footerWebsiteDisplay && (
                          <a
                            href={
                              /^https?:\/\//i.test(footerWebsiteUrl)
                                ? footerWebsiteUrl
                                : `https://${footerWebsiteUrl}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            className="email-footer-link"
                          >
                            {footerWebsiteDisplay || ACES_WEBSITE_DISPLAY}
                          </a>
                        )}
                        {footerExtraLine.trim() && (
                          <div className="email-footer-extra">{footerExtraLine.trim()}</div>
                        )}
                      </div>
                    </div>
                    <span className="muted" style={{ fontSize: 11.5 }}>
                      <strong>Copy Rich (Logo)</strong> &amp; <strong>Open in Gmail</strong> copy
                      the HTML logo signature — press <code>Ctrl/Cmd+V</code> in Gmail to embed the
                      logo.
                    </span>
                  </>
                )}
              </div>
            )}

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

            {!externalMode && opportunityId && (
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
                  Automatically advance linked opportunity to &ldquo;Contacted&rdquo; (if currently New/Qualified)
                </label>
                <div className="form-grid">
                  <div className="field">
                    <label>Next Follow-Up Action</label>
                    <input
                      className="input"
                      value={nextAction}
                      onChange={(e) => setNextAction(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Next Follow-Up Date</label>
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
              <Send size={14} />{' '}
              {saving
                ? 'Saving…'
                : externalMode
                  ? 'Save External Outreach Log'
                  : 'Save Outreach Log'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
