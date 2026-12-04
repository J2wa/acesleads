'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import { buildGmailComposeUrl } from '@/lib/constants';
import {
  appendContactFormToNotes,
  extractCompanyReachOptions,
  normalizeUrlSafe,
} from '@/lib/contact-utils';
import type {
  Company,
  CompanyContactSearchResult,
  Contact,
  FoundContactEmail,
  FoundContactForm,
  FoundOutreachOption,
  OutreachChannel,
} from '@/lib/types';

interface ContactFinderPanelProps {
  company: Company;
  companyContacts: Contact[];
  selectedContactId?: string;
  hasGeminiKey: boolean;
  compact?: boolean;
  onSelectContactId?: (contactId: string) => void;
  onSelectChannel?: (channel: OutreachChannel) => void;
  onOpenContactFormWithDraft?: (url: string) => void;
  onCreateContact?: (payload: Partial<Contact>) => Promise<Contact | void>;
  onUpdateContact?: (id: string, patch: Partial<Contact>) => Promise<Contact | void>;
  onUpdateCompany?: (id: string, patch: Partial<Company>) => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

const CONFIDENCE_LABELS: Record<FoundContactEmail['confidence'], { label: string; cls: string }> = {
  verified: { label: 'Verified on site', cls: 'pill-ok' },
  general_inbox: { label: 'Public inbox', cls: 'pill-blue' },
  likely_pattern: { label: 'Likely pattern', cls: 'pill-warn' },
};

export default function ContactFinderPanel({
  company,
  companyContacts,
  selectedContactId,
  hasGeminiKey,
  compact = false,
  onSelectContactId,
  onSelectChannel,
  onOpenContactFormWithDraft,
  onCreateContact,
  onUpdateContact,
  onUpdateCompany,
  onToast,
}: ContactFinderPanelProps) {
  const [searching, setSearching] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [savedKeys, setSavedKeys] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [result, setResult] = useState<CompanyContactSearchResult | null>(null);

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
      setResult(json.result as CompanyContactSearchResult);
      const foundEmails = json.result?.emails?.length || 0;
      const foundForms = json.result?.contact_forms?.length || 0;
      const foundOpts = json.result?.outreach_options?.length || 0;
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

  async function handleCopyEmail(email: string) {
    try {
      await navigator.clipboard.writeText(email);
      onToast?.(`Copied ${email}`);
    } catch {
      // ignore
    }
  }

  const websiteHref = normalizeUrlSafe(company.website || company.domain || '');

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

      {/* Saved Emails, Contact Forms & Direct Channels */}
      {(reach.contactEmails.length > 0 ||
        reach.contactForms.length > 0 ||
        reach.linkedinOptions.length > 0 ||
        websiteHref) && (
        <div className="contact-reach-chips">
          {reach.contactEmails.map((em) => {
            const isSelected = Boolean(em.contactId && em.contactId === selectedContactId);
            return (
              <div
                key={em.email}
                className={`reach-chip reach-chip-email ${isSelected ? 'reach-chip-active' : ''}`}
              >
                <button
                  type="button"
                  className="reach-chip-main"
                  onClick={() => {
                    if (em.contactId && onSelectContactId) {
                      onSelectContactId(em.contactId);
                      onSelectChannel?.('email');
                      onToast?.(`Selected ${em.name} (${em.email})`);
                    } else {
                      handleCopyEmail(em.email);
                    }
                  }}
                  title={
                    em.contactId && onSelectContactId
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
                  href={buildGmailComposeUrl({ to: em.email })}
                  target="_blank"
                  rel="noreferrer"
                  className="reach-chip-icon"
                  title="Open blank Gmail to this address"
                >
                  <ExternalLink size={11} />
                </a>
              </div>
            );
          })}

          {reach.contactForms.map((form) => (
            <button
              key={form.url}
              type="button"
              className="reach-chip reach-chip-form"
              onClick={() => {
                if (onOpenContactFormWithDraft) {
                  onOpenContactFormWithDraft(form.url);
                } else {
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
          ))}

          {reach.linkedinOptions.map((li) => (
            <a
              key={li.url}
              href={li.url}
              target="_blank"
              rel="noreferrer"
              className="reach-chip reach-chip-link"
              title={`Open LinkedIn for ${li.name}`}
            >
              <UserCheck size={12} />
              <span>LinkedIn · {li.name}</span>
              <ExternalLink size={11} />
            </a>
          ))}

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
          <div className="contact-ai-rec">
            <Sparkles size={13} style={{ color: 'var(--blue)', flexShrink: 0 }} />
            <span>
              <strong>Recommended route:</strong> {result.recommended_route}
            </span>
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
