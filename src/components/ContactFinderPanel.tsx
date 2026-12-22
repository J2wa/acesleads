'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import { buildAcesMailComposeUrl } from '@/lib/constants';
import {
  appendContactFormToNotes,
  appendContactMethodToNotes,
  extractCompanyReachOptions,
  normalizeUrlSafe,
  parseMultipleEmails,
} from '@/lib/contact-utils';
import type {
  Company,
  CompanyContactSearchResult,
  Contact,
  FoundContactEmail,
  FoundContactForm,
  FoundOutreachOption,
  OutreachChannel,
  OutreachContactMethod,
  OutreachContactMethodType,
} from '@/lib/types';

interface ManualMethodRow {
  id: string;
  type: OutreachContactMethodType;
  value: string;
  label: string;
}

interface ContactFinderPanelProps {
  company: Company;
  companyContacts: Contact[];
  selectedContactId?: string;
  selectedMethods?: OutreachContactMethod[];
  hasGeminiKey: boolean;
  compact?: boolean;
  onSelectContactId?: (contactId: string) => void;
  onToggleMethod?: (method: OutreachContactMethod) => void;
  onSelectChannel?: (channel: OutreachChannel) => void;
  onOpenContactFormWithDraft?: (url: string) => void;
  onCreateContact?: (payload: Partial<Contact>) => Promise<Contact | void>;
  onUpdateContact?: (id: string, patch: Partial<Contact>) => Promise<Contact | void>;
  onUpdateCompany?: (id: string, patch: Partial<Company>) => Promise<void>;
  onSaveSearchResult?: (result: CompanyContactSearchResult) => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

const CONFIDENCE_LABELS: Record<FoundContactEmail['confidence'], { label: string; cls: string }> = {
  verified: { label: 'Verified on site', cls: 'pill-ok' },
  general_inbox: { label: 'Public inbox', cls: 'pill-blue' },
  likely_pattern: { label: 'Likely pattern', cls: 'pill-warn' },
};

function makeManualRow(type: OutreachContactMethodType = 'email'): ManualMethodRow {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    value: '',
    label: '',
  };
}

export default function ContactFinderPanel({
  company,
  companyContacts,
  selectedContactId,
  selectedMethods,
  hasGeminiKey,
  compact = false,
  onSelectContactId,
  onToggleMethod,
  onSelectChannel,
  onOpenContactFormWithDraft,
  onCreateContact,
  onUpdateContact,
  onUpdateCompany,
  onSaveSearchResult,
  onToast,
}: ContactFinderPanelProps) {
  const [searching, setSearching] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [result, setResult] = useState<CompanyContactSearchResult | null>(null);

  // Quick multi-email / multi-method manual saver
  const [showManualAdd, setShowManualAdd] = useState(false);
  const [manualRows, setManualRows] = useState<ManualMethodRow[]>([makeManualRow('email')]);
  const [savingManual, setSavingManual] = useState(false);

  const reach = useMemo(
    () => extractCompanyReachOptions(company, companyContacts),
    [company, companyContacts]
  );

  const selectedContact = useMemo(
    () => companyContacts.find((c) => c.id === selectedContactId),
    [companyContacts, selectedContactId]
  );

  const selectedMissingEmail = Boolean(selectedContact && !selectedContact.email?.trim());

  async function handleRunSearch(targetPersonOverride?: string) {
    setError('');
    setSearching(true);
    try {
      const targetPerson =
        targetPersonOverride ??
        (selectedContact && !selectedContact.email?.trim()
          ? `${selectedContact.full_name}${selectedContact.role ? `, ${selectedContact.role}` : ''}`
          : undefined);

      const res = await fetch('/api/ai/find-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company_id: company.id,
          target_person: targetPerson,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'AI contact search failed.');
        return;
      }
      const found = json.result as CompanyContactSearchResult;
      setResult(found);
      if (onSaveSearchResult) {
        await onSaveSearchResult(found).catch(() => {});
      }
      const foundEmails = found?.emails?.length || 0;
      const foundForms = found?.contact_forms?.length || 0;
      const foundOpts = found?.outreach_options?.length || 0;
      onToast?.(
        `AI found ${foundEmails} email${foundEmails === 1 ? '' : 's'}, ${foundForms} contact form${foundForms === 1 ? '' : 's'}, and ${foundOpts} outreach option${foundOpts === 1 ? '' : 's'} for ${company.name}.`
      );
    } catch {
      setError('Network error while searching for contacts.');
    } finally {
      setSearching(false);
    }
  }

  async function handleSaveEmail(item: FoundContactEmail) {
    if (!onCreateContact && !onUpdateContact) return;
    const key = `email:${item.email}`;
    setSavingKey(key);
    setError('');
    try {
      // If a contact is currently selected and has no email, attach it directly when person matches or it's an update
      if (
        selectedContact &&
        !selectedContact.email?.trim() &&
        onUpdateContact &&
        (!item.person_name ||
          item.person_name.toLowerCase().includes(selectedContact.full_name.toLowerCase().split(' ')[0]))
      ) {
        const updated = await onUpdateContact(selectedContact.id, { email: item.email });
        setSavedKeys((prev) => ({ ...prev, [key]: true }));
        if (updated?.id) onSelectContactId?.(updated.id);
        onToast?.(`Saved ${item.email} to ${selectedContact.full_name}.`);
        return;
      }

      if (onCreateContact) {
        const created = await onCreateContact({
          company_id: company.id,
          full_name: item.person_name?.trim() || item.label || `${company.name} Team`,
          role: item.role?.trim() || item.label || 'Company Contact',
          email: item.email,
          preferred_channel: 'email',
          is_primary: companyContacts.length === 0,
          notes: item.source_url ? `Found via AI Contact Search: ${item.source_url}` : 'Found via AI Contact Search',
        });
        setSavedKeys((prev) => ({ ...prev, [key]: true }));
        if (created?.id) {
          onSelectContactId?.(created.id);
        }
        onSelectChannel?.('email');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save contact email.');
    } finally {
      setSavingKey(null);
    }
  }

  async function handleSaveForm(form: FoundContactForm) {
    if (!onUpdateCompany) return;
    const key = `form:${form.url}`;
    setSavingKey(key);
    setError('');
    try {
      const nextNotes = appendContactFormToNotes(company.notes || '', form.url, form.label);
      await onUpdateCompany(company.id, { notes: nextNotes });
      setSavedKeys((prev) => ({ ...prev, [key]: true }));
      onToast?.(`Saved contact form for ${company.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save contact form URL.');
    } finally {
      setSavingKey(null);
    }
  }

  async function handleSaveOption(opt: FoundOutreachOption) {
    if (!onCreateContact && !onUpdateCompany) return;
    const key = `opt:${opt.value}`;
    setSavingKey(key);
    setError('');
    try {
      const isUrl = /^https?:\/\//i.test(opt.value);
      if (opt.channel === 'vendor_application' && isUrl && onUpdateCompany) {
        const nextNotes = appendContactFormToNotes(company.notes || '', opt.value, opt.label);
        await onUpdateCompany(company.id, { notes: nextNotes });
        setSavedKeys((prev) => ({ ...prev, [key]: true }));
        onToast?.(`Saved ${opt.label} to ${company.name}.`);
        return;
      }

      if (onCreateContact) {
        const preferredChannel: Contact['preferred_channel'] =
          opt.channel === 'linkedin'
            ? 'linkedin'
            : opt.channel === 'whatsapp'
              ? 'whatsapp'
              : opt.channel === 'phone'
                ? 'call'
                : opt.channel === 'vendor_application'
                  ? 'vendor_application'
                  : 'email';

        const created = await onCreateContact({
          company_id: company.id,
          full_name: opt.person_name?.trim() || opt.label || `${company.name} Contact`,
          role: opt.role?.trim() || opt.label,
          linkedin_url: opt.channel === 'linkedin' ? opt.value : '',
          whatsapp: opt.channel === 'whatsapp' ? opt.value : '',
          phone: opt.channel === 'phone' ? opt.value : '',
          preferred_channel: preferredChannel,
          is_primary: companyContacts.length === 0,
          notes: [
            opt.notes || '',
            opt.channel !== 'linkedin' && opt.channel !== 'whatsapp' && opt.channel !== 'phone'
              ? `${opt.label}: ${opt.value}`
              : '',
          ]
            .filter(Boolean)
            .join(' · '),
        });
        setSavedKeys((prev) => ({ ...prev, [key]: true }));
        if (created?.id) onSelectContactId?.(created.id);
        if (opt.channel === 'linkedin') onSelectChannel?.('linkedin');
        if (opt.channel === 'whatsapp') onSelectChannel?.('whatsapp');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save outreach option.');
    } finally {
      setSavingKey(null);
    }
  }

  async function handleSaveAllFound() {
    if (!result || (!onCreateContact && !onUpdateCompany)) return;
    setSavingAll(true);
    setError('');
    try {
      let savedCount = 0;
      const newSaved: Record<string, boolean> = {};
      const existingEmails = new Set(reach.contactEmails.map((e) => e.email.toLowerCase()));
      let nextNotes = company.notes || '';
      const origNotes = nextNotes;
      let hasAnyContact = companyContacts.length > 0;

      if (onCreateContact) {
        for (const em of result.emails) {
          const clean = em.email.trim().toLowerCase();
          if (!clean || existingEmails.has(clean)) continue;
          const created = await onCreateContact({
            company_id: company.id,
            full_name: em.person_name?.trim() || em.label || `${company.name} Team`,
            role: em.role?.trim() || em.label || 'Company Contact',
            email: clean,
            preferred_channel: 'email',
            is_primary: !hasAnyContact,
            notes: em.source_url
              ? `Found via AI Contact Search: ${em.source_url}`
              : 'Found via AI Contact Search',
          });
          existingEmails.add(clean);
          hasAnyContact = true;
          newSaved[`email:${em.email}`] = true;
          savedCount++;
          if (created?.id && !selectedContactId) onSelectContactId?.(created.id);
        }
      }

      if (onUpdateCompany) {
        for (const form of result.contact_forms) {
          const updated = appendContactFormToNotes(nextNotes, form.url, form.label);
          if (updated !== nextNotes) {
            nextNotes = updated;
            newSaved[`form:${form.url}`] = true;
            savedCount++;
          }
        }
      }

      for (const opt of result.outreach_options) {
        const key = `opt:${opt.value}`;
        if (savedKeys[key]) continue;
        const isUrl = /^https?:\/\//i.test(opt.value);
        if (opt.channel === 'vendor_application' && isUrl && onUpdateCompany) {
          const updated = appendContactFormToNotes(nextNotes, opt.value, opt.label);
          if (updated !== nextNotes) {
            nextNotes = updated;
            newSaved[key] = true;
            savedCount++;
          }
        } else if (onCreateContact) {
          const preferredChannel: Contact['preferred_channel'] =
            opt.channel === 'linkedin'
              ? 'linkedin'
              : opt.channel === 'whatsapp'
                ? 'whatsapp'
                : opt.channel === 'phone'
                  ? 'call'
                  : opt.channel === 'vendor_application'
                    ? 'vendor_application'
                    : 'email';
          await onCreateContact({
            company_id: company.id,
            full_name: opt.person_name?.trim() || opt.label || `${company.name} Contact`,
            role: opt.role?.trim() || opt.label,
            linkedin_url: opt.channel === 'linkedin' ? opt.value : '',
            whatsapp: opt.channel === 'whatsapp' ? opt.value : '',
            phone: opt.channel === 'phone' ? opt.value : '',
            preferred_channel: preferredChannel,
            is_primary: !hasAnyContact,
            notes: [
              opt.notes || '',
              opt.channel !== 'linkedin' && opt.channel !== 'whatsapp' && opt.channel !== 'phone'
                ? `${opt.label}: ${opt.value}`
                : '',
            ]
              .filter(Boolean)
              .join(' · '),
          });
          hasAnyContact = true;
          newSaved[key] = true;
          savedCount++;
        }
      }

      if (onUpdateCompany && nextNotes !== origNotes) {
        await onUpdateCompany(company.id, { notes: nextNotes });
      }

      setSavedKeys((prev) => ({ ...prev, ...newSaved }));
      onToast?.(
        savedCount > 0
          ? `Saved ${savedCount} contact email${savedCount === 1 ? '' : 's'} & method${savedCount === 1 ? '' : 's'} to ${company.name}.`
          : 'All found contacts and forms are already saved.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save all found contacts.');
    } finally {
      setSavingAll(false);
    }
  }

  async function handleSaveManualRows() {
    if (!onCreateContact && !onUpdateCompany) return;
    const filled = manualRows.filter((r) => r.value.trim());
    if (filled.length === 0) {
      setError('Enter at least one email, contact form URL, LinkedIn, WhatsApp, or phone.');
      return;
    }

    setSavingManual(true);
    setError('');
    try {
      let savedCount = 0;
      const existingEmails = new Set(reach.contactEmails.map((em) => em.email.toLowerCase()));
      let nextNotes = company.notes || '';
      const origNotes = nextNotes;
      let hasAnyContact = companyContacts.length > 0;
      let firstCreatedId = '';

      for (const row of filled) {
        const val = row.value.trim();
        const label = row.label.trim();

        if (row.type === 'email') {
          const emails = parseMultipleEmails(val);
          if (emails.length === 0) continue;
          for (const em of emails) {
            if (existingEmails.has(em) || !onCreateContact) continue;
            const created = await onCreateContact({
              company_id: company.id,
              full_name: label || em.split('@')[0],
              role: label ? 'Company Contact' : 'Email Contact',
              email: em,
              preferred_channel: 'email',
              is_primary: !hasAnyContact,
              notes: 'Saved manually via multi-contact adder.',
            });
            existingEmails.add(em);
            hasAnyContact = true;
            savedCount++;
            if (created?.id && !firstCreatedId) firstCreatedId = created.id;
            onToggleMethod?.({ type: 'email', value: em, label: label || undefined });
          }
        } else if (row.type === 'contact_form' || row.type === 'vendor_portal') {
          const cleanUrl = normalizeUrlSafe(val);
          if (cleanUrl && onUpdateCompany) {
            const formLabel =
              label || (row.type === 'vendor_portal' ? 'Vendor Portal' : 'Contact Form');
            const updated = appendContactFormToNotes(nextNotes, cleanUrl, formLabel);
            if (updated !== nextNotes) {
              nextNotes = updated;
              savedCount++;
            }
            onToggleMethod?.({ type: row.type, value: cleanUrl, label: formLabel });
          }
        } else if (row.type === 'linkedin' && onCreateContact) {
          const cleanUrl = normalizeUrlSafe(val) || val;
          const created = await onCreateContact({
            company_id: company.id,
            full_name: label || `${company.name} (LinkedIn)`,
            role: 'LinkedIn Contact',
            linkedin_url: cleanUrl,
            preferred_channel: 'linkedin',
            is_primary: !hasAnyContact,
            notes: 'Saved manually via multi-contact adder.',
          });
          hasAnyContact = true;
          savedCount++;
          if (created?.id && !firstCreatedId) firstCreatedId = created.id;
          onToggleMethod?.({ type: 'linkedin', value: cleanUrl, label: label || 'LinkedIn' });
        } else if (row.type === 'whatsapp' && onCreateContact) {
          const created = await onCreateContact({
            company_id: company.id,
            full_name: label || `${company.name} (WhatsApp)`,
            role: 'WhatsApp Contact',
            whatsapp: val,
            preferred_channel: 'whatsapp',
            is_primary: !hasAnyContact,
            notes: 'Saved manually via multi-contact adder.',
          });
          hasAnyContact = true;
          savedCount++;
          if (created?.id && !firstCreatedId) firstCreatedId = created.id;
          onToggleMethod?.({ type: 'whatsapp', value: val, label: label || 'WhatsApp' });
        } else if (row.type === 'phone' && onCreateContact) {
          const created = await onCreateContact({
            company_id: company.id,
            full_name: label || `${company.name} (Phone)`,
            role: 'Phone Contact',
            phone: val,
            preferred_channel: 'call',
            is_primary: !hasAnyContact,
            notes: 'Saved manually via multi-contact adder.',
          });
          hasAnyContact = true;
          savedCount++;
          if (created?.id && !firstCreatedId) firstCreatedId = created.id;
          onToggleMethod?.({ type: 'phone', value: val, label: label || 'Phone' });
        } else if (onUpdateCompany) {
          const updated = appendContactMethodToNotes(nextNotes, label || 'Contact Method', val);
          if (updated !== nextNotes) {
            nextNotes = updated;
            savedCount++;
          }
          onToggleMethod?.({ type: 'other', value: val, label: label || 'Other' });
        }
      }

      if (onUpdateCompany && nextNotes !== origNotes) {
        await onUpdateCompany(company.id, { notes: nextNotes });
      }
      if (firstCreatedId && !selectedContactId) {
        onSelectContactId?.(firstCreatedId);
      }

      setManualRows([makeManualRow('email')]);
      setShowManualAdd(false);
      onToast?.(
        savedCount > 0
          ? `Saved ${savedCount} contact email/method${savedCount === 1 ? '' : 's'} to ${company.name}.`
          : 'Those contact methods were already saved.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save contact methods.');
    } finally {
      setSavingManual(false);
    }
  }

  async function handleCopyEmail(email: string) {
    try {
      await navigator.clipboard.writeText(email);
      onToast?.(`Copied ${email}`);
    } catch {
      // ignore
    }
  }

  const websiteHref = normalizeUrlSafe(company.website || company.domain || '');
  const unsavedAiCount = useMemo(() => {
    if (!result) return 0;
    const emailCount = result.emails.filter(
      (em) =>
        !savedKeys[`email:${em.email}`] &&
        !reach.contactEmails.some((e) => e.email === em.email.toLowerCase())
    ).length;
    const formCount = result.contact_forms.filter(
      (f) =>
        !savedKeys[`form:${f.url}`] &&
        !reach.contactForms.some((rf) => rf.url.toLowerCase() === f.url.toLowerCase())
    ).length;
    const optCount = result.outreach_options.filter((o) => !savedKeys[`opt:${o.value}`]).length;
    return emailCount + formCount + optCount;
  }, [result, savedKeys, reach.contactEmails, reach.contactForms]);

  const isMethodSelected = (type: OutreachContactMethodType, value: string) =>
    Boolean(
      selectedMethods?.some(
        (m) => m.type === type && m.value.toLowerCase() === value.toLowerCase()
      )
    );

  return (
    <div className={`contact-reach-box ${!reach.hasEmailOrForm ? 'contact-reach-missing' : ''}`}>
      <div className="contact-reach-head">
        <div>
          <div className="contact-reach-title">
            <Mail size={13} />
            <span>
              {reach.hasEmailOrForm
                ? `Saved Contact Emails & Forms · ${company.name}`
                : `No Contact Email or Contact Form Saved for ${company.name}`}
            </span>
          </div>
          {!reach.hasEmailOrForm && (
            <div className="contact-reach-sub">
              Use Gemini Google Search to find their official contact email, contact form URL, or
              decision-maker outreach options.
            </div>
          )}
          {reach.hasEmailOrForm && selectedMissingEmail && selectedContact && (
            <div className="contact-reach-sub">
              <strong>{selectedContact.full_name}</strong> has no email saved yet — search with AI
              to find their email or LinkedIn.
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {(onCreateContact || onUpdateCompany) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowManualAdd((v) => !v)}
              title="Add multiple contact emails, contact form URLs, LinkedIn, WhatsApp, or phone numbers"
            >
              <Plus size={13} /> {showManualAdd ? 'Hide Adder' : 'Add Emails / Methods'}
            </button>
          )}

          <button
            type="button"
            className={`btn btn-sm ${
              !reach.hasEmailOrForm || selectedMissingEmail ? 'btn-primary' : 'btn-secondary'
            }`}
            disabled={searching || !hasGeminiKey}
            onClick={() => handleRunSearch()}
            title={
              hasGeminiKey
                ? 'Use Gemini live Google Search to find contact emails, contact forms, and decision-maker outreach options'
                : 'Configure Gemini API key in Team & Settings first'
            }
          >
            {searching ? (
              <>
                <RefreshCw size={13} className="spin" /> Searching Web…
              </>
            ) : (
              <>
                <Search size={13} />{' '}
                {selectedMissingEmail && selectedContact
                  ? `AI Find Email for ${selectedContact.full_name.split(' ')[0]}`
                  : !reach.hasEmailOrForm
                    ? 'AI Find Contact Email / Form'
                    : 'AI Find More Contacts'}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Inline Multi-Email / Multi-Method Quick Adder */}
      {showManualAdd && (onCreateContact || onUpdateCompany) && (
        <div
          style={{
            padding: 12,
            borderRadius: 10,
            border: '1px solid var(--line-2)',
            background: 'var(--surface)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>
              Add Multiple Contact Emails &amp; Methods for {company.name}
            </div>
            <span className="muted" style={{ fontSize: 11.5 }}>
              Tip: Paste comma-separated emails in one Email row, or add multiple rows.
            </span>
          </div>

          {manualRows.map((row) => (
            <div key={row.id} className="multi-method-row">
              <select
                className="select"
                style={{ fontSize: 12, padding: '6px 8px' }}
                value={row.type}
                onChange={(e) => {
                  const nextType = e.target.value as OutreachContactMethodType;
                  setManualRows((prev) =>
                    prev.map((r) => (r.id === row.id ? { ...r, type: nextType } : r))
                  );
                }}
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
                  row.type === 'email'
                    ? 'a@company.com, b@company.com'
                    : row.type === 'contact_form' || row.type === 'vendor_portal'
                      ? 'https://company.com/contact'
                      : row.type === 'linkedin'
                        ? 'https://linkedin.com/in/...'
                        : row.type === 'whatsapp' || row.type === 'phone'
                          ? '+1 555-0199'
                          : 'Handle, Slack, Discord, Telegram, etc.'
                }
                value={row.value}
                onChange={(e) => {
                  const val = e.target.value;
                  setManualRows((prev) =>
                    prev.map((r) => (r.id === row.id ? { ...r, value: val } : r))
                  );
                }}
              />

              <input
                className="input"
                style={{ fontSize: 12.5, padding: '6px 9px' }}
                placeholder="Person / Label (opt.)"
                value={row.label}
                onChange={(e) => {
                  const label = e.target.value;
                  setManualRows((prev) =>
                    prev.map((r) => (r.id === row.id ? { ...r, label } : r))
                  );
                }}
              />

              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={manualRows.length <= 1}
                onClick={() =>
                  setManualRows((prev) => prev.filter((r) => r.id !== row.id))
                }
                title="Remove row"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setManualRows((prev) => [...prev, makeManualRow('email')])}
              >
                <Plus size={12} /> Add Email Row
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setManualRows((prev) => [...prev, makeManualRow('contact_form')])}
              >
                <Plus size={12} /> Add Form / Method
              </button>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowManualAdd(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={savingManual}
                onClick={handleSaveManualRows}
              >
                {savingManual ? 'Saving…' : 'Save All to Company'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved Emails, Contact Forms & Direct Channels */}
      {(reach.contactEmails.length > 0 ||
        reach.contactForms.length > 0 ||
        reach.linkedinOptions.length > 0 ||
        reach.otherChannels.length > 0 ||
        websiteHref) && (
        <div className="contact-reach-chips">
          {reach.contactEmails.map((em) => {
            const isSelected =
              isMethodSelected('email', em.email) ||
              Boolean(em.contactId && em.contactId === selectedContactId);
            return (
              <div
                key={em.email}
                className={`reach-chip reach-chip-email ${isSelected ? 'reach-chip-active' : ''}`}
              >
                <button
                  type="button"
                  className="reach-chip-main"
                  onClick={() => {
                    if (onToggleMethod) {
                      onToggleMethod({
                        type: 'email',
                        value: em.email,
                        label: em.name || undefined,
                      });
                      if (em.contactId && onSelectContactId && !selectedContactId) {
                        onSelectContactId(em.contactId);
                      }
                      onSelectChannel?.('email');
                    } else if (em.contactId && onSelectContactId) {
                      onSelectContactId(em.contactId);
                      onSelectChannel?.('email');
                      onToast?.(`Selected ${em.name} (${em.email})`);
                    } else {
                      handleCopyEmail(em.email);
                    }
                  }}
                  title={
                    onToggleMethod
                      ? `Toggle ${em.email} in this outreach's recipients`
                      : em.contactId && onSelectContactId
                        ? `Select ${em.name} (${em.email}) as recipient`
                        : `Copy ${em.email}`
                  }
                >
                  <Mail size={12} />
                  <span className="mono">{em.email}</span>
                  {em.name && !em.name.toLowerCase().includes(em.email.toLowerCase()) && (
                    <span className="reach-chip-meta">· {em.name}</span>
                  )}
                </button>
                <button
                  type="button"
                  className="reach-chip-icon"
                  onClick={() => handleCopyEmail(em.email)}
                  title="Copy email address"
                >
                  <Copy size={11} />
                </button>
                <a
                  href={buildAcesMailComposeUrl({ to: em.email })}
                  target="_blank"
                  rel="noreferrer"
                  className="reach-chip-icon"
                  title="Open blank ACES Mail compose to this address"
                >
                  <ExternalLink size={11} />
                </a>
              </div>
            );
          })}

          {reach.contactForms.map((form) => {
            const formSelected = isMethodSelected('contact_form', form.url);
            return (
              <div
                key={form.url}
                className={`reach-chip reach-chip-form ${formSelected ? 'reach-chip-active' : ''}`}
              >
                <button
                  type="button"
                  className="reach-chip-main"
                  onClick={() => {
                    if (onToggleMethod) {
                      onToggleMethod({
                        type: 'contact_form',
                        value: form.url,
                        label: form.label,
                      });
                    }
                    if (onOpenContactFormWithDraft) {
                      onOpenContactFormWithDraft(form.url);
                    } else if (!onToggleMethod) {
                      window.open(form.url, '_blank', 'noopener,noreferrer');
                    }
                  }}
                  title={
                    onOpenContactFormWithDraft
                      ? `Open ${form.url} and copy your drafted pitch to paste into the form`
                      : `Open ${form.url}`
                  }
                >
                  <Globe size={12} />
                  <span>{form.label}</span>
                  <ExternalLink size={11} />
                </button>
              </div>
            );
          })}

          {reach.linkedinOptions.map((li) => {
            const liSelected = isMethodSelected('linkedin', li.url);
            return (
              <div
                key={li.url}
                className={`reach-chip reach-chip-link ${liSelected ? 'reach-chip-active' : ''}`}
              >
                {onToggleMethod ? (
                  <button
                    type="button"
                    className="reach-chip-main"
                    onClick={() => {
                      onToggleMethod({
                        type: 'linkedin',
                        value: li.url,
                        label: li.name,
                      });
                    }}
                    title={`Toggle LinkedIn (${li.name}) as outreach method`}
                  >
                    <UserCheck size={12} />
                    <span>LinkedIn · {li.name}</span>
                  </button>
                ) : (
                  <a
                    href={li.url}
                    target="_blank"
                    rel="noreferrer"
                    className="reach-chip-main"
                    title={`Open LinkedIn for ${li.name}`}
                  >
                    <UserCheck size={12} />
                    <span>LinkedIn · {li.name}</span>
                  </a>
                )}
                <a
                  href={li.url}
                  target="_blank"
                  rel="noreferrer"
                  className="reach-chip-icon"
                  title={`Open LinkedIn for ${li.name}`}
                >
                  <ExternalLink size={11} />
                </a>
              </div>
            );
          })}

          {reach.otherChannels.map((ch) => {
            const methodType: OutreachContactMethodType = /whatsapp/i.test(ch.label)
              ? 'whatsapp'
              : /phone/i.test(ch.label)
                ? 'phone'
                : 'other';
            const chSelected = isMethodSelected(methodType, ch.value);
            return (
              <div
                key={`${ch.label}-${ch.value}`}
                className={`reach-chip reach-chip-link ${chSelected ? 'reach-chip-active' : ''}`}
              >
                <button
                  type="button"
                  className="reach-chip-main"
                  onClick={() => {
                    if (onToggleMethod) {
                      onToggleMethod({
                        type: methodType,
                        value: ch.value,
                        label: ch.label,
                      });
                    } else if (ch.href) {
                      window.open(ch.href, '_blank', 'noopener,noreferrer');
                    } else {
                      handleCopyEmail(ch.value);
                    }
                  }}
                  title={onToggleMethod ? `Toggle ${ch.label} (${ch.value})` : ch.value}
                >
                  {methodType === 'phone' || methodType === 'whatsapp' ? (
                    <Phone size={11} />
                  ) : (
                    <Link2 size={11} />
                  )}
                  <span>
                    {ch.label}: <span className="mono">{ch.value}</span>
                  </span>
                </button>
              </div>
            );
          })}

          {!compact && websiteHref && (
            <a
              href={websiteHref}
              target="_blank"
              rel="noreferrer"
              className="reach-chip reach-chip-link"
              title={`Visit ${websiteHref}`}
            >
              <Globe size={12} />
              <span>Website</span>
              <ExternalLink size={11} />
            </a>
          )}
        </div>
      )}

      {error && (
        <div className="banner banner-danger" style={{ padding: '8px 10px', fontSize: 12 }}>
          {error}
        </div>
      )}

      {searching && (
        <AcesLoader
          variant="compact"
          title={`Gemini is searching the web for ${company.name} contacts & forms…`}
          estimatedMs={5500}
          steps={[
            `Scanning ${company.domain || company.name} for public contact emails…`,
            'Checking official contact, demo, and partner inquiry forms…',
            'Finding decision-makers & alternative outreach channels…',
          ]}
        />
      )}

      {/* AI Search Results */}
      {result && !searching && (
        <div className="contact-ai-results">
          <div
            className="contact-ai-rec"
            style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 200 }}>
              <Sparkles size={13} style={{ color: 'var(--blue)', flexShrink: 0 }} />
              <span>
                <strong>Recommended route:</strong> {result.recommended_route}
              </span>
            </div>
            {(onCreateContact || onUpdateCompany) && unsavedAiCount > 1 && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={savingAll}
                onClick={handleSaveAllFound}
              >
                <Plus size={12} />{' '}
                {savingAll ? 'Saving All…' : `Save All Found (${unsavedAiCount})`}
              </button>
            )}
          </div>

          {result.emails.length > 0 && (
            <div className="contact-ai-group">
              <div className="contact-ai-group-title">Found Emails ({result.emails.length})</div>
              {result.emails.map((em) => {
                const key = `email:${em.email}`;
                const alreadyExists = reach.contactEmails.some((e) => e.email === em.email);
                const isSaved = savedKeys[key] || alreadyExists;
                const badge = CONFIDENCE_LABELS[em.confidence];
                return (
                  <div key={em.email} className="contact-ai-row">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 12.5 }}>
                          {em.email}
                        </span>
                        <span className={`pill ${badge.cls}`} style={{ fontSize: 10.5 }}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                        {em.person_name ? `${em.person_name}` : em.label}
                        {em.role ? ` · ${em.role}` : ''}
                        {em.source_url && (
                          <>
                            {' '}
                            ·{' '}
                            <a
                              href={em.source_url}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: 'var(--blue)' }}
                            >
                              source ↗
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleCopyEmail(em.email)}
                        title="Copy email"
                      >
                        <Copy size={12} />
                      </button>
                      {(onCreateContact || onUpdateContact) && (
                        <button
                          type="button"
                          className={`btn btn-sm ${isSaved ? 'btn-ok' : 'btn-primary'}`}
                          disabled={isSaved || savingKey === key}
                          onClick={() => handleSaveEmail(em)}
                        >
                          {isSaved ? (
                            <>
                              <CheckCircle2 size={12} /> Saved
                            </>
                          ) : savingKey === key ? (
                            'Saving…'
                          ) : (
                            <>
                              <Plus size={12} /> Save &amp; Use
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {result.contact_forms.length > 0 && (
            <div className="contact-ai-group">
              <div className="contact-ai-group-title">
                Contact Forms &amp; Inquiry Pages ({result.contact_forms.length})
              </div>
              {result.contact_forms.map((form) => {
                const key = `form:${form.url}`;
                const alreadyExists = reach.contactForms.some(
                  (f) => f.url.toLowerCase() === form.url.toLowerCase()
                );
                const isSaved = savedKeys[key] || alreadyExists;
                return (
                  <div key={form.url} className="contact-ai-row">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--ink)' }}>
                        {form.label}
                      </div>
                      <a
                        href={form.url}
                        target="_blank"
                        rel="noreferrer"
                        className="mono"
                        style={{
                          fontSize: 11.5,
                          color: 'var(--blue)',
                          wordBreak: 'break-all',
                        }}
                      >
                        {form.url} ↗
                      </a>
                      {form.notes && (
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 1 }}>
                          {form.notes}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          if (onOpenContactFormWithDraft) {
                            onOpenContactFormWithDraft(form.url);
                          } else {
                            window.open(form.url, '_blank', 'noopener,noreferrer');
                          }
                        }}
                      >
                        <ExternalLink size={12} /> Open
                      </button>
                      {onUpdateCompany && (
                        <button
                          type="button"
                          className={`btn btn-sm ${isSaved ? 'btn-ok' : 'btn-secondary'}`}
                          disabled={isSaved || savingKey === key}
                          onClick={() => handleSaveForm(form)}
                        >
                          {isSaved ? (
                            <>
                              <CheckCircle2 size={12} /> Saved
                            </>
                          ) : savingKey === key ? (
                            'Saving…'
                          ) : (
                            <>
                              <Plus size={12} /> Save Form
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {result.outreach_options.length > 0 && (
            <div className="contact-ai-group">
              <div className="contact-ai-group-title">
                People &amp; Alternative Outreach Options ({result.outreach_options.length})
              </div>
              {result.outreach_options.map((opt) => {
                const key = `opt:${opt.value}`;
                const isSaved = Boolean(savedKeys[key]);
                const isUrl = /^https?:\/\//i.test(opt.value);
                return (
                  <div key={`${opt.channel}-${opt.value}`} className="contact-ai-row">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="pill" style={{ fontSize: 10.5 }}>
                          {opt.channel}
                        </span>
                        <span style={{ fontWeight: 600, fontSize: 12.5 }}>{opt.label}</span>
                      </div>
                      <div
                        className="mono muted"
                        style={{ fontSize: 11.5, marginTop: 2, wordBreak: 'break-all' }}
                      >
                        {isUrl ? (
                          <a
                            href={opt.value}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: 'var(--blue)' }}
                          >
                            {opt.value} ↗
                          </a>
                        ) : (
                          opt.value
                        )}
                      </div>
                      {opt.notes && (
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 1 }}>
                          {opt.notes}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                      {isUrl && (
                        <a
                          href={opt.value}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-ghost btn-sm"
                        >
                          <ExternalLink size={12} />
                        </a>
                      )}
                      {(onCreateContact || onUpdateCompany) && (
                        <button
                          type="button"
                          className={`btn btn-sm ${isSaved ? 'btn-ok' : 'btn-secondary'}`}
                          disabled={isSaved || savingKey === key}
                          onClick={() => handleSaveOption(opt)}
                        >
                          {isSaved ? (
                            <>
                              <CheckCircle2 size={12} /> Saved
                            </>
                          ) : savingKey === key ? (
                            'Saving…'
                          ) : (
                            <>
                              <Plus size={12} /> Save
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {result.emails.length === 0 &&
            result.contact_forms.length === 0 &&
            result.outreach_options.length === 0 && (
              <div className="muted" style={{ fontSize: 12 }}>
                No public contact email or contact form was returned in search results. Try opening{' '}
                {websiteHref ? (
                  <a href={websiteHref} target="_blank" rel="noreferrer" style={{ color: 'var(--blue)' }}>
                    their website ↗
                  </a>
                ) : (
                  'their website'
                )}{' '}
                directly.
              </div>
            )}

          {result.citations.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 11, color: 'var(--muted)' }}>
              <span>Sources:</span>
              {result.citations.map((c) => (
                <a
                  key={c.url}
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--blue)' }}
                >
                  {c.title.length > 36 ? `${c.title.slice(0, 36)}…` : c.title} ↗
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
