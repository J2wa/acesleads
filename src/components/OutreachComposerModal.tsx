'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  Wand2,
  X,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import ContactFinderPanel from './ContactFinderPanel';
import {
  addDaysIsoDate,
  buildAcesMailComposeUrl,
  fillTemplateVars,
  OUTREACH_CHANNELS,
  REPLY_STATUSES,
  ROLE_LABELS,
  SERVICE_LINES,
  todayIsoDate,
} from '@/lib/constants';
import { parseMultipleEmails } from '@/lib/contact-utils';
import {
  ACES_WEBSITE_DISPLAY,
  ACES_WEBSITE_URL,
  analyzeOutreachDeliverability,
  copyRichEmailToClipboard,
  formatEmailBody,
  isRoleInboxEmail,
} from '@/lib/email-format';
import type {
  Company,
  CompanyIntelProfile,
  Contact,
  Opportunity,
  OutreachChannel,
  OutreachContactMethod,
  OutreachContactMethodType,
  OutreachTemplate,
  OutreachTone,
  ReplyStatus,
  SavedOutreachDraftIntel,
  TemplateServiceLine,
  TeamMember,
} from '@/lib/types';

type DraftPayloadInput = Omit<SavedOutreachDraftIntel, 'saved_at' | 'saved_by' | 'saved_by_id'>;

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
const DRAFT_STORAGE_PREFIX = 'aces_outreach_draft_v1_';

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

function loadLocalDraft(companyId: string): SavedOutreachDraftIntel | null {
  if (typeof window === 'undefined' || !companyId) return null;
  try {
    const raw = window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${companyId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedOutreachDraftIntel;
    if (!parsed || (!parsed.subject?.trim() && !parsed.body?.trim())) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveLocalDraft(companyId: string, draft: SavedOutreachDraftIntel | null) {
  if (typeof window === 'undefined' || !companyId) return;
  try {
    if (!draft || (!draft.subject?.trim() && !draft.body?.trim())) {
      window.localStorage.removeItem(`${DRAFT_STORAGE_PREFIX}${companyId}`);
    } else {
      window.localStorage.setItem(`${DRAFT_STORAGE_PREFIX}${companyId}`, JSON.stringify(draft));
    }
  } catch {
    // ignore storage quota / privacy errors
  }
}

function buildDraftFingerprint(companyId: string, draft: DraftPayloadInput): string {
  return JSON.stringify({
    companyId,
    opportunity_id: draft.opportunity_id || '',
    contact_id: draft.contact_id || '',
    channel: draft.channel,
    service_line: draft.service_line,
    tone: draft.tone,
    template_id: draft.template_id || '',
    extra_instructions: draft.extra_instructions || '',
    subject: draft.subject,
    body: draft.body,
    pitch_summary: draft.pitch_summary,
    sent_from_email: draft.sent_from_email || '',
    contact_methods: draft.contact_methods || [],
  });
}

function formatSavedTimestamp(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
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
  companyIntel?: Record<string, CompanyIntelProfile>;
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
  onAutosaveDraft?: (companyId: string, draft: DraftPayloadInput | null) => Promise<void>;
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
  companyIntel,
  hasGeminiKey,
  initialCompanyId,
  initialOpportunityId,
  initialContactId,
  initialExternalMode = false,
  initialDraft,
  onSaveOutreach,
  onAutosaveDraft,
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

  const hasExplicitInitialDraft = Boolean(
    initialDraft && (initialDraft.subject?.trim() || initialDraft.body?.trim())
  );
  const initialSavedDraft: SavedOutreachDraftIntel | null =
    !initialExternalMode && !hasExplicitInitialDraft && defaultCompanyId
      ? companyIntel?.[defaultCompanyId]?.outreach_draft || loadLocalDraft(defaultCompanyId)
      : null;

  // External outreach (outside website) tracking mode
  const [externalMode, setExternalMode] = useState(initialExternalMode);
  const [externalCompanyName, setExternalCompanyName] = useState('');
  const [externalWebsite, setExternalWebsite] = useState('');
  const [externalContactName, setExternalContactName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [externalSource, setExternalSource] = useState('Personal Gmail');
  const [sentDate, setSentDate] = useState(todayIsoDate());

  // Email sender tracking ("What email address we used to send")
  const [sentFromEmail, setSentFromEmail] = useState(
    () => initialSavedDraft?.sent_from_email || loadLastFromEmail(currentUser.email || '')
  );

  // Standard CRM linking
  const [companyId, setCompanyId] = useState(defaultCompanyId);
  const [opportunityId, setOpportunityId] = useState(
    initialOpportunityId || initialSavedDraft?.opportunity_id || ''
  );
  const [contactId, setContactId] = useState(
    initialContactId || initialSavedDraft?.contact_id || defaultPrimaryContact?.id || ''
  );
  const [assignedToId, setAssignedToId] = useState(currentUser.id);
  const [channel, setChannel] = useState<OutreachChannel>(
    initialDraft?.channel || initialSavedDraft?.channel || 'email'
  );
  const [serviceLine, setServiceLine] = useState<TemplateServiceLine>(
    initialDraft?.serviceLine ||
      initialSavedDraft?.service_line ||
      defaultCompany?.service_fit[0] ||
      'annotation_data'
  );
  const [tone, setTone] = useState<OutreachTone>(initialSavedDraft?.tone || 'founder_pitch');
  const [templateId, setTemplateId] = useState(initialSavedDraft?.template_id || '');
  const [extraInstructions, setExtraInstructions] = useState(
    initialSavedDraft?.extra_instructions || ''
  );
  const [subject, setSubject] = useState(
    initialDraft?.subject || initialSavedDraft?.subject || ''
  );
  const [body, setBody] = useState(initialDraft?.body || initialSavedDraft?.body || '');
  const [pitchSummary, setPitchSummary] = useState(
    initialDraft?.pitchSummary || initialSavedDraft?.pitch_summary || ''
  );

  // Multiple contact emails & methods for this outreach (and optional auto-save to company)
  const [outreachMethods, setOutreachMethods] = useState<OutreachContactMethod[]>(
    initialSavedDraft?.contact_methods || []
  );
  const [newMethodType, setNewMethodType] = useState<OutreachContactMethodType>('email');
  const [newMethodValue, setNewMethodValue] = useState('');
  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [saveMethodsToCompany, setSaveMethodsToCompany] = useState(true);

  // Autosave tracking state
  const [autosaveStatus, setAutosaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    initialSavedDraft ? 'saved' : 'idle'
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    initialSavedDraft?.saved_at || null
  );
  const [lastSavedBy, setLastSavedBy] = useState<string>(initialSavedDraft?.saved_by || '');
  const [lastDraftModel, setLastDraftModel] = useState<string>(initialSavedDraft?.model || '');
  const [restoredBanner, setRestoredBanner] = useState<boolean>(Boolean(initialSavedDraft));

  const lastSavedFingerprintRef = useRef<string>(
    initialSavedDraft && defaultCompanyId
      ? buildDraftFingerprint(defaultCompanyId, {
          opportunity_id: initialOpportunityId || initialSavedDraft.opportunity_id || null,
          contact_id:
            initialContactId || initialSavedDraft.contact_id || defaultPrimaryContact?.id || null,
          channel: initialSavedDraft.channel || 'email',
          service_line:
            initialSavedDraft.service_line || defaultCompany?.service_fit[0] || 'annotation_data',
          tone: initialSavedDraft.tone || 'founder_pitch',
          template_id: initialSavedDraft.template_id || '',
          extra_instructions: initialSavedDraft.extra_instructions || '',
          subject: initialSavedDraft.subject || '',
          body: initialSavedDraft.body || '',
          pitch_summary: initialSavedDraft.pitch_summary || '',
          sent_from_email:
            initialSavedDraft.sent_from_email || loadLastFromEmail(currentUser.email || ''),
          contact_methods: initialSavedDraft.contact_methods || [],
          model: initialSavedDraft.model || '',
        })
      : ''
  );
  const autosaveTimerRef = useRef<number | null>(null);
  const submittingRef = useRef(false);

  // Modifiable email sign-off/footer (plain text without logo/links by default for cold deliverability)
  const [includeLogoFooter, setIncludeLogoFooter] = useState(false);
  const [pendingSendAction, setPendingSendAction] = useState<'copy' | 'gmail' | null>(null);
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

  const persistDraftNow = useCallback(
    async (targetCompanyId: string, draft: DraftPayloadInput | null) => {
      if (!targetCompanyId) return;
      const nowIso = new Date().toISOString();
      if (!draft || (!draft.subject.trim() && !draft.body.trim())) {
        saveLocalDraft(targetCompanyId, null);
        lastSavedFingerprintRef.current = '';
        setAutosaveStatus('idle');
        setLastSavedAt(null);
        setLastSavedBy('');
        setRestoredBanner(false);
        if (onAutosaveDraft) {
          try {
            await onAutosaveDraft(targetCompanyId, null);
          } catch {
            // ignore clear failure
          }
        }
        return;
      }

      const fp = buildDraftFingerprint(targetCompanyId, draft);
      lastSavedFingerprintRef.current = fp;
      saveLocalDraft(targetCompanyId, {
        ...draft,
        saved_at: nowIso,
        saved_by: currentUser.full_name,
        saved_by_id: currentUser.id,
      });

      if (!onAutosaveDraft) {
        setAutosaveStatus('saved');
        setLastSavedAt(nowIso);
        setLastSavedBy(currentUser.full_name);
        return;
      }

      setAutosaveStatus('saving');
      try {
        await onAutosaveDraft(targetCompanyId, draft);
        setAutosaveStatus('saved');
        setLastSavedAt(nowIso);
        setLastSavedBy(currentUser.full_name);
      } catch {
        // Local backup is still preserved
        setAutosaveStatus('error');
      }
    },
    [currentUser.full_name, currentUser.id, onAutosaveDraft]
  );

  // Debounced autosave while editing an unsent draft for a CRM company
  useEffect(() => {
    if (!open || externalMode || !companyId || submittingRef.current) return;
    if (!subject.trim() && !body.trim()) return;

    const payload: DraftPayloadInput = {
      opportunity_id: opportunityId || null,
      contact_id: contactId || null,
      channel,
      service_line: serviceLine,
      tone,
      template_id: templateId,
      extra_instructions: extraInstructions,
      subject,
      body,
      pitch_summary: pitchSummary,
      sent_from_email: sentFromEmail,
      contact_methods: outreachMethods,
      model: lastDraftModel,
    };

    const fp = buildDraftFingerprint(companyId, payload);
    if (fp === lastSavedFingerprintRef.current) return;

    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      if (!submittingRef.current) {
        void persistDraftNow(companyId, payload);
      }
    }, 900);

    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
    };
  }, [
    open,
    externalMode,
    companyId,
    opportunityId,
    contactId,
    channel,
    serviceLine,
    tone,
    templateId,
    extraInstructions,
    subject,
    body,
    pitchSummary,
    sentFromEmail,
    outreachMethods,
    lastDraftModel,
    persistDraftNow,
  ]);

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

  function getFooterOptions(overrideIncludeLogoFooter?: boolean) {
    const withRichFooter =
      overrideIncludeLogoFooter !== undefined ? overrideIncludeLogoFooter : includeLogoFooter;
    return {
      senderName: footerSenderName.trim() || currentUser.full_name,
      senderTitle: footerSenderTitle.trim(),
      senderCompany: footerSenderCompany.trim() || 'ACES Intelligence',
      websiteUrl: withRichFooter ? footerWebsiteUrl.trim() : '',
      extraLine: withRichFooter ? footerExtraLine.trim() : '',
      includeFooter: true,
      includeWebsiteLink: withRichFooter,
    };
  }

  function handleToggleLogoFooter(checked: boolean) {
    setIncludeLogoFooter(checked);
    if ((channel === 'email' || channel === 'meeting') && body.trim()) {
      setBody(
        formatEmailBody(body, {
          companyName: activeCompanyName,
          recipientName: activeRecipientName,
          channel,
          ...getFooterOptions(checked),
        })
      );
    }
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
    const nextSubject = fillTemplateVars(tpl.subject_template || '', vars);
    const filled = fillTemplateVars(tpl.body_template, vars);
    const nextBody = formatEmailBody(filled, {
      companyName: activeCompanyName,
      recipientName: activeRecipientName,
      channel: tpl.channel,
      ...getFooterOptions(),
    });
    const nextSummary = `Used template "${tpl.name}" for ${activeCompanyName}`;
    setChannel(tpl.channel);
    setServiceLine(tpl.service_line);
    setSubject(nextSubject);
    setBody(nextBody);
    setPitchSummary(nextSummary);
    setRestoredBanner(false);
    if (!externalMode && companyId) {
      void persistDraftNow(companyId, {
        opportunity_id: opportunityId || null,
        contact_id: contactId || null,
        channel: tpl.channel,
        service_line: tpl.service_line,
        tone,
        template_id: tplId,
        extra_instructions: extraInstructions,
        subject: nextSubject,
        body: nextBody,
        pitch_summary: nextSummary,
        sent_from_email: sentFromEmail,
        contact_methods: outreachMethods,
        model: '',
      });
    }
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
      const nextSubject = json.generated.subject || '';
      const formatted = formatEmailBody(json.generated.body || '', {
        companyName: activeCompanyName,
        recipientName: activeRecipientName,
        channel,
        ...getFooterOptions(),
      });
      const nextSummary = json.generated.pitch_summary || '';
      setSubject(nextSubject);
      setBody(formatted);
      setPitchSummary(nextSummary);
      setLastDraftModel(json.model || '');
      setRestoredBanner(false);

      if (!externalMode && company?.id) {
        void persistDraftNow(company.id, {
          opportunity_id: opportunityId || null,
          contact_id: contactId || null,
          channel,
          service_line: serviceLine,
          tone,
          template_id: templateId,
          extra_instructions: extraInstructions,
          subject: nextSubject,
          body: formatted,
          pitch_summary: nextSummary,
          sent_from_email: sentFromEmail,
          contact_methods: outreachMethods,
          model: json.model || '',
        });
      }

      onToast(
        isRegenerate
          ? `Regenerated ${channel} draft in Joshua's voice (${json.model}) · Autosaved`
          : `Drafted ${channel} pitch in Joshua's voice (${json.model}) · Autosaved`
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
      const nextSubject = json.generated.subject || subject;
      if (json.generated.subject) setSubject(json.generated.subject);
      const formatted = formatEmailBody(json.generated.body || body, {
        companyName: activeCompanyName,
        recipientName: activeRecipientName,
        channel,
        ...getFooterOptions(),
      });
      const nextSummary = json.generated.pitch_summary || pitchSummary;
      setBody(formatted);
      if (json.generated.pitch_summary) setPitchSummary(json.generated.pitch_summary);
      setLastDraftModel(json.model || '');
      setRestoredBanner(false);

      if (!externalMode && company?.id) {
        void persistDraftNow(company.id, {
          opportunity_id: opportunityId || null,
          contact_id: contactId || null,
          channel,
          service_line: serviceLine,
          tone,
          template_id: templateId,
          extra_instructions: extraInstructions,
          subject: nextSubject,
          body: formatted,
          pitch_summary: nextSummary,
          sent_from_email: sentFromEmail,
          contact_methods: outreachMethods,
          model: json.model || '',
        });
      }

      onToast(`Revised & formatted your draft in Joshua's voice (${json.model}) · Autosaved`);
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

  const isEmailChannel = channel === 'email' || channel === 'meeting';

  const effectiveContactMethods: OutreachContactMethod[] = [];
  {
    const seen = new Set<string>();
    const add = (m: OutreachContactMethod) => {
      const val = m.type === 'email' ? m.value.trim().toLowerCase() : m.value.trim();
      if (!val) return;
      const key = `${m.type}:${val.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      effectiveContactMethods.push(
        m.label?.trim()
          ? { type: m.type, value: val, label: m.label.trim() }
          : { type: m.type, value: val }
      );
    };

    if (!externalMode && selectedContact?.email?.trim()) {
      add({
        type: 'email',
        value: selectedContact.email.trim(),
        label: selectedContact.full_name,
      });
    }
    if (externalMode && recipientEmail.trim()) {
      for (const em of parseMultipleEmails(recipientEmail)) {
        add({
          type: 'email',
          value: em,
          label: externalContactName.trim() || undefined,
        });
      }
    }
    for (const m of outreachMethods) add(m);
  }

  const effectiveRecipientEmails = effectiveContactMethods
    .filter((m) => m.type === 'email')
    .map((m) => m.value.toLowerCase());

  const pendingTypedEmails =
    newMethodType === 'email' && newMethodValue.trim() ? parseMultipleEmails(newMethodValue) : [];
  const allCandidateRecipientEmails = Array.from(
    new Set([...effectiveRecipientEmails, ...pendingTypedEmails])
  );

  const deliverabilityWarnings = isEmailChannel
    ? analyzeOutreachDeliverability({
        recipientEmails: allCandidateRecipientEmails,
        sentFromEmail,
        includeLogoFooter,
      })
    : [];
  const highRiskRecipientWarnings = deliverabilityWarnings.filter((w) => w.severity === 'high');

  function handleKeepSingleRecipient() {
    const preferredEmail =
      allCandidateRecipientEmails.find((em) => !isRoleInboxEmail(em)) ||
      allCandidateRecipientEmails[0];
    if (!preferredEmail) return;
    if (externalMode) {
      setRecipientEmail(preferredEmail);
      setOutreachMethods((prev) => prev.filter((m) => m.type !== 'email'));
    } else {
      const matchedContact = companyContacts.find(
        (c) => c.email?.trim().toLowerCase() === preferredEmail
      );
      if (matchedContact) {
        setContactId(matchedContact.id);
      } else if (
        selectedContact?.email &&
        selectedContact.email.trim().toLowerCase() !== preferredEmail
      ) {
        setContactId('');
      }
      setOutreachMethods((prev) => {
        const nonEmails = prev.filter((m) => m.type !== 'email');
        if (matchedContact) return nonEmails;
        const matchedMethod = prev.find(
          (m) => m.type === 'email' && m.value.trim().toLowerCase() === preferredEmail
        );
        return matchedMethod
          ? [matchedMethod, ...nonEmails]
          : [{ type: 'email', value: preferredEmail }, ...nonEmails];
      });
    }
    if (newMethodType === 'email' && pendingTypedEmails.length > 0) {
      setNewMethodValue('');
    }
    setPendingSendAction(null);
    onToast(`Trimmed to a single recipient (${preferredEmail}) for 1-to-1 deliverability.`);
  }

  async function handleCopy(bypassWarning = false) {
    if (!bypassWarning && isEmailChannel && highRiskRecipientWarnings.length > 0) {
      setPendingSendAction('copy');
      return;
    }
    setPendingSendAction(null);
    const footerOpts = getFooterOptions();
    if (isEmailChannel && includeLogoFooter) {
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
    const plainBody = isEmailChannel
      ? formatEmailBody(body, {
          companyName: activeCompanyName,
          recipientName: activeRecipientName,
          channel,
          ...footerOpts,
        })
      : body;
    if (isEmailChannel && plainBody && plainBody !== body) {
      setBody(plainBody);
    }
    const combined = subject ? `Subject: ${subject}\n\n${plainBody}` : plainBody;
    await navigator.clipboard.writeText(combined);
    onToast(
      isEmailChannel
        ? 'Copied plain-text email (no logo or links) to clipboard.'
        : 'Copied message to clipboard.'
    );
  }

  function toggleOutreachMethod(method: OutreachContactMethod) {
    const val = method.type === 'email' ? method.value.trim().toLowerCase() : method.value.trim();
    if (!val) return;
    const key = `${method.type}:${val.toLowerCase()}`;
    setPendingSendAction(null);
    setOutreachMethods((prev) => {
      const exists = prev.some((m) => `${m.type}:${m.value.toLowerCase()}` === key);
      if (exists) {
        return prev.filter((m) => `${m.type}:${m.value.toLowerCase()}` !== key);
      }
      return [...prev, { ...method, value: val }];
    });
  }

  function removeOutreachMethod(method: OutreachContactMethod) {
    const key = `${method.type}:${method.value.toLowerCase()}`;
    setPendingSendAction(null);
    setOutreachMethods((prev) =>
      prev.filter((m) => `${m.type}:${m.value.toLowerCase()}` !== key)
    );
    if (
      !externalMode &&
      method.type === 'email' &&
      selectedContact?.email?.trim().toLowerCase() === method.value.toLowerCase()
    ) {
      setContactId('');
    }
  }

  function handleAddOutreachMethod() {
    const raw = newMethodValue.trim();
    if (!raw) return;
    const label = newMethodLabel.trim();

    if (newMethodType === 'email') {
      const parsed = parseMultipleEmails(raw);
      if (parsed.length === 0) {
        onToast('Enter one or more valid email addresses.', true);
        return;
      }
      setPendingSendAction(null);
      setOutreachMethods((prev) => {
        const next = [...prev];
        for (const em of parsed) {
          const key = `email:${em}`;
          if (!next.some((m) => `${m.type}:${m.value.toLowerCase()}` === key)) {
            next.push(label ? { type: 'email', value: em, label } : { type: 'email', value: em });
          }
        }
        return next;
      });
    } else {
      const key = `${newMethodType}:${raw.toLowerCase()}`;
      setOutreachMethods((prev) => {
        if (prev.some((m) => `${m.type}:${m.value.toLowerCase()}` === key)) return prev;
        return [
          ...prev,
          label ? { type: newMethodType, value: raw, label } : { type: newMethodType, value: raw },
        ];
      });
    }
    setNewMethodValue('');
    setNewMethodLabel('');
  }

  async function handleOpenAcesMail(bypassWarning = false) {
    if (!bypassWarning && isEmailChannel && highRiskRecipientWarnings.length > 0) {
      setPendingSendAction('gmail');
      return;
    }
    setPendingSendAction(null);
    const to = effectiveRecipientEmails.join(', ');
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
            'Opened ACES Mail & copied rich logo signature — paste with Ctrl/Cmd+V if you want the logo signature!'
          );
        }
      } catch {
        // Ignore clipboard denial; still open ACES Mail compose URL below
      }
    }
    const href = buildAcesMailComposeUrl({ to, subject, body: formatted || body });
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

    // If user typed a value in the inline method input without clicking "Add", include it automatically!
    const finalMethods: OutreachContactMethod[] = [...effectiveContactMethods];
    if (newMethodValue.trim()) {
      if (newMethodType === 'email') {
        for (const em of parseMultipleEmails(newMethodValue)) {
          if (!finalMethods.some((m) => m.type === 'email' && m.value.toLowerCase() === em)) {
            finalMethods.push(
              newMethodLabel.trim()
                ? { type: 'email', value: em, label: newMethodLabel.trim() }
                : { type: 'email', value: em }
            );
          }
        }
      } else {
        const val = newMethodValue.trim();
        if (
          !finalMethods.some(
            (m) => m.type === newMethodType && m.value.toLowerCase() === val.toLowerCase()
          )
        ) {
          finalMethods.push(
            newMethodLabel.trim()
              ? { type: newMethodType, value: val, label: newMethodLabel.trim() }
              : { type: newMethodType, value: val }
          );
        }
      }
    }
    const finalEmails = Array.from(
      new Set(
        finalMethods.filter((m) => m.type === 'email').map((m) => m.value.toLowerCase())
      )
    );

    setSaving(true);
    setError('');
    submittingRef.current = true;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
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
        recipient_email: finalEmails[0] || '',
        recipient_emails: finalEmails,
        contact_methods: finalMethods,
        save_methods_to_company: saveMethodsToCompany,
        is_external: externalMode,
        external_source: externalMode ? externalSource.trim() : '',
        advance_opportunity_stage: externalMode ? false : advanceStage,
        next_action: !externalMode && opportunityId ? nextAction.trim() : undefined,
        next_action_date: !externalMode && opportunityId ? nextActionDate : undefined,
      });
      if (!externalMode && companyId) {
        saveLocalDraft(companyId, null);
        lastSavedFingerprintRef.current = '';
      }
      onClose();
    } catch (err) {
      submittingRef.current = false;
      setError(err instanceof Error ? err.message : 'Failed to log outreach.');
    } finally {
      setSaving(false);
    }
  }

  function flushCurrentDraftIfDirty() {
    if (externalMode || !companyId || submittingRef.current) return;
    if (!subject.trim() && !body.trim()) return;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    const payload: DraftPayloadInput = {
      opportunity_id: opportunityId || null,
      contact_id: contactId || null,
      channel,
      service_line: serviceLine,
      tone,
      template_id: templateId,
      extra_instructions: extraInstructions,
      subject,
      body,
      pitch_summary: pitchSummary,
      sent_from_email: sentFromEmail,
      contact_methods: outreachMethods,
      model: lastDraftModel,
    };
    const fp = buildDraftFingerprint(companyId, payload);
    if (fp !== lastSavedFingerprintRef.current) {
      void persistDraftNow(companyId, payload);
    }
  }

  function handleSafeClose() {
    flushCurrentDraftIfDirty();
    if (!externalMode && companyId && (subject.trim() || body.trim())) {
      onToast(`Autosaved draft kept for ${activeCompanyName} — reopen anytime to send.`);
    }
    onClose();
  }

  async function handleDiscardDraft() {
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    setSubject('');
    setBody('');
    setPitchSummary('');
    setTemplateId('');
    setExtraInstructions('');
    setLastDraftModel('');
    setRestoredBanner(false);
    if (!externalMode && companyId) {
      await persistDraftNow(companyId, null);
      onToast(`Cleared saved draft for ${activeCompanyName}.`);
    }
  }

  function handleSwitchCompany(nextCid: string) {
    flushCurrentDraftIfDirty();
    setCompanyId(nextCid);
    const nextComp = companies.find((c) => c.id === nextCid);
    const cContacts = contacts.filter((c) => c.company_id === nextCid);
    const cPrimary = cContacts.find((c) => c.is_primary) || cContacts[0];
    const saved = nextCid
      ? companyIntel?.[nextCid]?.outreach_draft || loadLocalDraft(nextCid)
      : null;

    if (saved) {
      setOpportunityId(saved.opportunity_id || '');
      setContactId(saved.contact_id || cPrimary?.id || '');
      setChannel(saved.channel || 'email');
      setServiceLine(saved.service_line || nextComp?.service_fit[0] || 'annotation_data');
      setTone(saved.tone || 'founder_pitch');
      setTemplateId(saved.template_id || '');
      setExtraInstructions(saved.extra_instructions || '');
      setSubject(saved.subject || '');
      setBody(saved.body || '');
      setPitchSummary(saved.pitch_summary || '');
      setOutreachMethods(saved.contact_methods || []);
      if (saved.sent_from_email) setSentFromEmail(saved.sent_from_email);
      setLastDraftModel(saved.model || '');
      setAutosaveStatus('saved');
      setLastSavedAt(saved.saved_at || null);
      setLastSavedBy(saved.saved_by || '');
      setRestoredBanner(true);
      lastSavedFingerprintRef.current = buildDraftFingerprint(nextCid, {
        opportunity_id: saved.opportunity_id || null,
        contact_id: saved.contact_id || cPrimary?.id || null,
        channel: saved.channel || 'email',
        service_line: saved.service_line || nextComp?.service_fit[0] || 'annotation_data',
        tone: saved.tone || 'founder_pitch',
        template_id: saved.template_id || '',
        extra_instructions: saved.extra_instructions || '',
        subject: saved.subject || '',
        body: saved.body || '',
        pitch_summary: saved.pitch_summary || '',
        sent_from_email: saved.sent_from_email || sentFromEmail,
        contact_methods: saved.contact_methods || [],
        model: saved.model || '',
      });
    } else {
      setOpportunityId('');
      setContactId(cPrimary?.id || '');
      setServiceLine(nextComp?.service_fit[0] || 'annotation_data');
      setTemplateId('');
      setExtraInstructions('');
      setSubject('');
      setBody('');
      setPitchSummary('');
      setOutreachMethods([]);
      setLastDraftModel('');
      setAutosaveStatus('idle');
      setLastSavedAt(null);
      setLastSavedBy('');
      setRestoredBanner(false);
      lastSavedFingerprintRef.current = '';
    }
  }

  return (
    <div className="overlay">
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!externalMode && companyId && (autosaveStatus === 'saving' || (autosaveStatus === 'saved' && (subject.trim() || body.trim()))) && (
              <span
                className={`pill ${autosaveStatus === 'saving' ? 'pill-warn' : 'pill-ok'}`}
                style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                title="Drafts are automatically saved for this company until you mark outreach as sent."
              >
                {autosaveStatus === 'saving' ? (
                  <>
                    <Clock size={11} /> Saving draft…
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={11} /> Draft autosaved
                    {lastSavedAt ? ` · ${formatSavedTimestamp(lastSavedAt)}` : ''}
                  </>
                )}
              </span>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleSafeClose}
              title="Close composer (any unsent draft stays autosaved)"
            >
              <X size={17} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-body">
            {error && <div className="banner banner-danger">{error}</div>}

            {!externalMode && companyId && (subject.trim() || body.trim()) && (autosaveStatus === 'saved' || autosaveStatus === 'error') && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                  padding: '8px 12px',
                  borderRadius: 10,
                  background: restoredBanner ? '#eef6ff' : '#f3fbf7',
                  border: '1px solid var(--line-2)',
                  fontSize: 12,
                }}
              >
                <span style={{ color: 'var(--ink-2)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={13} style={{ color: 'var(--ok)', flexShrink: 0 }} />
                  {restoredBanner ? (
                    <>
                      <strong>Resumed autosaved draft</strong> for <strong>{activeCompanyName}</strong>
                      {lastSavedAt ? ` (saved ${formatSavedTimestamp(lastSavedAt)}` : ''}
                      {lastSavedBy ? ` by ${lastSavedBy}` : ''}
                      {lastSavedAt ? ')' : ''} — not marked as sent yet.
                    </>
                  ) : autosaveStatus === 'error' ? (
                    <>
                      Draft saved locally in your browser for <strong>{activeCompanyName}</strong>{' '}
                      (will sync on next edit).
                    </>
                  ) : (
                    <>
                      <strong>Autosaved draft</strong> for <strong>{activeCompanyName}</strong>
                      {lastSavedAt ? ` · ${formatSavedTimestamp(lastSavedAt)}` : ''} — stays saved
                      until you click <strong>Save Outreach Log</strong>.
                    </>
                  )}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5, color: 'var(--danger)' }}
                  onClick={handleDiscardDraft}
                >
                  <Trash2 size={12} /> Discard Draft
                </button>
              </div>
            )}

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
                  <label>Recipient Email(s) (optional — comma-separated for multiple)</label>
                  <input
                    className="input"
                    placeholder="alex@novarobotics.ai, partnerships@novarobotics.ai"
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
                    onChange={(e) => handleSwitchCompany(e.target.value)}
                  >
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {companyIntel?.[c.id]?.outreach_draft ? ' (Draft Saved)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label>Primary Contact</label>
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
                selectedMethods={effectiveContactMethods}
                hasGeminiKey={hasGeminiKey}
                compact
                onSelectContactId={(id) => setContactId(id)}
                onToggleMethod={toggleOutreachMethod}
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

            {/* Multiple Contact Emails & Outreach Methods Tracker */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                border: '1px solid var(--line)',
                background: '#fafbfe',
                display: 'flex',
                flexDirection: 'column',
                gap: 9,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>
                  Recipients &amp; Contact Methods Used ({effectiveContactMethods.length})
                </div>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    color: 'var(--muted)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={saveMethodsToCompany}
                    onChange={(e) => setSaveMethodsToCompany(e.target.checked)}
                  />
                  Also save new emails &amp; methods to company Contacts / Profile
                </label>
              </div>

              {effectiveContactMethods.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {effectiveContactMethods.map((m) => {
                    const isRoleEmail =
                      isEmailChannel && m.type === 'email' && isRoleInboxEmail(m.value);
                    return (
                      <span
                        key={`${m.type}:${m.value}`}
                        className={`pill ${
                          isRoleEmail
                            ? 'pill-warn'
                            : m.type === 'email'
                              ? 'pill-blue'
                              : m.type === 'contact_form' || m.type === 'vendor_portal'
                                ? 'pill-ok'
                                : ''
                        }`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 11.5,
                          padding: '3px 8px',
                        }}
                        title={
                          isRoleEmail
                            ? 'Generic role inbox — higher spam risk for cold outreach'
                            : undefined
                        }
                      >
                        {isRoleEmail ? (
                          <AlertTriangle size={11} />
                        ) : m.type === 'email' ? (
                          <Mail size={11} />
                        ) : m.type === 'contact_form' || m.type === 'vendor_portal' ? (
                          <Globe size={11} />
                        ) : m.type === 'phone' || m.type === 'whatsapp' ? (
                          <Phone size={11} />
                        ) : (
                          <Link2 size={11} />
                        )}
                        <span className="mono">{m.value}</span>
                        {isRoleEmail && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              letterSpacing: '0.03em',
                              opacity: 0.9,
                            }}
                          >
                            role inbox
                          </span>
                        )}
                        {m.label && !m.value.toLowerCase().includes(m.label.toLowerCase()) && (
                          <span style={{ opacity: 0.78 }}>({m.label})</span>
                        )}
                        <button
                          type="button"
                          onClick={() => removeOutreachMethod(m)}
                          style={{
                            border: 0,
                            background: 'none',
                            padding: 0,
                            marginLeft: 2,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            opacity: 0.7,
                          }}
                          title="Remove from this outreach"
                        >
                          <X size={11} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {deliverabilityWarnings.length > 0 && (
                <div
                  className={`banner ${
                    highRiskRecipientWarnings.length > 0 ? 'banner-danger' : 'banner-warn'
                  }`}
                  role="alert"
                  style={{
                    padding: '10px 12px',
                    fontSize: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={14} />
                      Deliverability Warning{deliverabilityWarnings.length > 1 ? 's' : ''}
                    </strong>
                    {allCandidateRecipientEmails.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: 11.5, padding: '3px 9px' }}
                        onClick={handleKeepSingleRecipient}
                      >
                        Keep 1 recipient only
                      </button>
                    )}
                  </div>
                  <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {deliverabilityWarnings.map((w) => (
                      <li key={w.id} style={{ lineHeight: 1.45 }}>
                        <strong>{w.title}:</strong> {w.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="multi-method-row">
                <select
                  className="select"
                  style={{ fontSize: 12, padding: '6px 8px' }}
                  value={newMethodType}
                  onChange={(e) =>
                    setNewMethodType(e.target.value as OutreachContactMethodType)
                  }
                >
                  <option value="email">Email(s)</option>
                  <option value="contact_form">Contact Form</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="phone">Phone</option>
                  <option value="vendor_portal">Vendor Portal</option>
                  <option value="other">Other Method</option>
                </select>
                <input
                  className="input"
                  style={{ fontSize: 12.5, padding: '6px 9px' }}
                  placeholder={
                    newMethodType === 'email'
                      ? 'Add email(s): founder@co.ai, ops@co.ai'
                      : newMethodType === 'contact_form' || newMethodType === 'vendor_portal'
                        ? 'https://company.com/contact'
                        : newMethodType === 'linkedin'
                          ? 'https://linkedin.com/in/...'
                          : newMethodType === 'whatsapp' || newMethodType === 'phone'
                            ? '+1 555-0199'
                            : 'Handle, Slack, Telegram, etc.'
                  }
                  value={newMethodValue}
                  onChange={(e) => setNewMethodValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddOutreachMethod();
                    }
                  }}
                />
                <input
                  className="input"
                  style={{ fontSize: 12.5, padding: '6px 9px' }}
                  placeholder="Name / label (opt.)"
                  value={newMethodLabel}
                  onChange={(e) => setNewMethodLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddOutreachMethod();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleAddOutreachMethod}
                >
                  <Plus size={12} /> Add
                </button>
              </div>
              <div className="muted" style={{ fontSize: 11.5 }}>
                {!externalMode
                  ? 'Click any saved contact chip above to toggle it, or add extra emails/forms/channels here. Gmail Compose will include all selected emails.'
                  : 'Add multiple recipient emails, contact form URLs, LinkedIn, WhatsApp, or phone numbers — all will be saved on the outreach and company.'}
              </div>
            </div>

            {!externalMode && company?.buying_signal && (
              <div className="banner" style={{ padding: '10px 13px', fontSize: 12.5 }}>
                <span>
                  <strong>Buying Signal:</strong> {company.buying_signal}
                </span>
              </div>
            )}

            {!externalMode && company && companyIntel?.[company.id]?.fit_check && (
              <details
                style={{
                  padding: '9px 13px',
                  borderRadius: 10,
                  border: '1px solid var(--line-2)',
                  background: '#f3fbf7',
                  fontSize: 12.5,
                }}
              >
                <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--ink)' }}>
                  Saved Fit Check Intel ({companyIntel[company.id].fit_check!.data.verdict.toUpperCase()} ·{' '}
                  {Math.round(
                    companyIntel[company.id].fit_check!.data.can_aces_help_probability * 100
                  )}
                  % fit · saved{' '}
                  {new Date(companyIntel[company.id].fit_check!.saved_at).toLocaleDateString()})
                </summary>
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div>
                    <strong>Assessment:</strong>{' '}
                    {companyIntel[company.id].fit_check!.data.honest_assessment}
                  </div>
                  {companyIntel[company.id].fit_check!.data.what_they_need.length > 0 && (
                    <div>
                      <strong>Verified Needs:</strong>{' '}
                      {companyIntel[company.id].fit_check!.data.what_they_need.join(' · ')}
                    </div>
                  )}
                  {companyIntel[company.id].fit_check!.data.recommended_pilot_offer && (
                    <div>
                      <strong>Recommended Offer:</strong>{' '}
                      {companyIntel[company.id].fit_check!.data.recommended_pilot_offer}
                    </div>
                  )}
                </div>
              </details>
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
                  style={{ width: 205 }}
                  value={tone}
                  onChange={(e) => setTone(e.target.value as OutreachTone)}
                >
                  <option value="founder_pitch">Mode: Founder Pitch</option>
                  <option value="direct_inquiry">Mode: Direct Inquiry</option>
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
                      : tone === 'direct_inquiry'
                        ? 'Optional verified detail (e.g. "tried their TTS demo" — only add details you actually verified)'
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
              {tone === 'direct_inquiry' && (
                <div
                  className="muted"
                  style={{
                    marginTop: 8,
                    fontSize: 11.5,
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: 'var(--blue-tint)',
                    border: '1px solid var(--line)',
                  }}
                >
                  <strong>Direct Inquiry mode:</strong> Short 2-paragraph email — picks 1 fitting
                  service, asks 1 direct question, and shares 1 concrete example of what ACES can
                  deliver. Only uses specific product details when verified in the lead record or
                  entered above.
                </div>
              )}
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
                    onClick={() => void handleCopy(false)}
                    title={
                      isEmailChannel && includeLogoFooter
                        ? 'Copies rich HTML email with logo & website footer for pasting directly into Gmail'
                        : isEmailChannel
                          ? 'Copies plain-text email without logo image or website links (best for cold deliverability)'
                          : 'Copy message to clipboard'
                    }
                  >
                    <Copy size={13} />{' '}
                    {isEmailChannel
                      ? includeLogoFooter
                        ? 'Copy Rich (Logo)'
                        : 'Copy Plain Text'
                      : 'Copy'}
                  </button>
                  {isEmailChannel && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={!body}
                      onClick={() => void handleOpenAcesMail(false)}
                      title={
                        includeLogoFooter
                          ? 'Opens ACES Mail compose with formatted paragraphs and copies the rich logo signature to your clipboard (Ctrl/Cmd+V in ACES Mail)'
                          : 'Opens ACES Mail compose with clean plain-text formatting (no HTML logo or links)'
                      }
                    >
                      <ExternalLink size={13} /> Open in ACES Mail
                    </button>
                  )}
                </div>
              </div>
              {pendingSendAction && highRiskRecipientWarnings.length > 0 && (
                <div
                  className="banner banner-danger"
                  role="alertdialog"
                  aria-label="Confirm sending despite deliverability warnings"
                  style={{
                    padding: '10px 12px',
                    fontSize: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                    <AlertTriangle size={14} />
                    Confirm before {pendingSendAction === 'gmail' ? 'opening ACES Mail' : 'copying'}:
                    high spam risk detected
                  </div>
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: 18,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                    }}
                  >
                    {highRiskRecipientWarnings.map((w) => (
                      <li key={w.id} style={{ lineHeight: 1.4 }}>
                        <strong>{w.title}</strong> — {w.detail}
                      </li>
                    ))}
                  </ul>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setPendingSendAction(null)}
                    >
                      Go Back &amp; Edit Recipients
                    </button>
                    {allCandidateRecipientEmails.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={handleKeepSingleRecipient}
                      >
                        Keep 1 Recipient Only
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => {
                        if (pendingSendAction === 'gmail') {
                          void handleOpenAcesMail(true);
                        } else {
                          void handleCopy(true);
                        }
                      }}
                    >
                      {pendingSendAction === 'gmail'
                        ? 'Open in ACES Mail Anyway'
                        : 'Copy Message Anyway'}
                    </button>
                  </div>
                </div>
              )}
              <textarea
                className="textarea"
                style={{ minHeight: 195, lineHeight: 1.6 }}
                placeholder="Write your own personalized draft here (then click 'Rephrase My Draft' to polish & format it with Gemini), or click 'Generate with Gemini' above…"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </div>

            {/* Modifiable Email Sign-Off & Optional HTML Logo Footer (plain text by default for cold deliverability) */}
            {isEmailChannel && (
              <div className="email-footer-preview">
                <div className="email-footer-head">
                  <label className="email-footer-toggle">
                    <input
                      type="checkbox"
                      checked={includeLogoFooter}
                      onChange={(e) => handleToggleLogoFooter(e.target.checked)}
                    />
                    <span>Include HTML logo &amp; website link footer (warm threads only)</span>
                  </label>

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
                      <Pencil size={12} />{' '}
                      {editingFooter
                        ? 'Done Editing'
                        : includeLogoFooter
                          ? 'Modify Footer'
                          : 'Modify Sign-Off'}
                    </button>
                  </div>
                </div>

                {!includeLogoFooter && (
                  <span className="muted" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
                    <strong>Plain-text mode (default for cold outreach):</strong> signs off as{' '}
                    <code>
                      Best, {footerSenderName || 'ACES Intelligence Team'} ·{' '}
                      {footerSenderTitle
                        ? `${footerSenderTitle}, ${footerSenderCompany || 'ACES Intelligence'}`
                        : footerSenderCompany || 'ACES Intelligence'}
                    </code>{' '}
                    with no HTML logo image or links.
                  </span>
                )}

                {editingFooter && (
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
                      {includeLogoFooter && (
                        <>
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
                        </>
                      )}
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
                          <Check size={12} />{' '}
                          {includeLogoFooter ? 'Apply Footer to Message' : 'Apply Sign-Off'}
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
                      <strong>Copy Rich (Logo)</strong> &amp; <strong>Open in ACES Mail</strong> copy
                      the HTML logo signature — press <code>Ctrl/Cmd+V</code> in ACES Mail to embed the
                      logo. Best saved for warm threads after a reply.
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
            <button type="button" className="btn btn-ghost" onClick={handleSafeClose}>
              {!externalMode && companyId && (subject.trim() || body.trim())
                ? 'Close (Keep Draft)'
                : 'Cancel'}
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
