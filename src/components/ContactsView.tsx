'use client';

import React, { useMemo, useState } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  Globe,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  buildGmailComposeUrl,
  CHANNEL_LABEL_MAP,
  toCsv,
} from '@/lib/constants';
import { extractCompanyReachOptions, normalizeUrlSafe } from '@/lib/contact-utils';
import { getCompanyWorkflowInfo } from '@/lib/workflow';
import type {
  Company,
  Contact,
  Opportunity,
  OutreachLog,
  PartnerRecord,
} from '@/lib/types';

interface ContactsViewProps {
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  partners: PartnerRecord[];
  onOpenCompany: (companyId: string) => void;
  onOpenComposer: (companyId?: string, opportunityId?: string, contactId?: string) => void;
  onCreateContact: (payload: Partial<Contact>) => Promise<Contact | void>;
  onUpdateContact: (id: string, patch: Partial<Contact>) => Promise<Contact | void>;
  onDeleteContact: (id: string) => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

interface UnifiedContactRow {
  rowKey: string;
  source: 'contact' | 'partner';
  contact?: Contact;
  partner?: PartnerRecord;
  company?: Company;
  full_name: string;
  role: string;
  email: string;
  phone: string;
  whatsapp: string;
  linkedin_url: string;
  preferred_channel: Contact['preferred_channel'];
  is_primary: boolean;
  notes: string;
  contactFormUrl: string;
  workflowLabel: string;
  workflowPillClass: string;
  workflowBucket: string;
}

function toWhatsAppLink(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  return digits.length >= 7 ? `https://wa.me/${digits}` : '';
}

export default function ContactsView({
  companies,
  contacts,
  opportunities,
  outreachLogs,
  partners,
  onOpenCompany,
  onOpenComposer,
  onCreateContact,
  onUpdateContact,
  onDeleteContact,
  onToast,
}: ContactsViewProps) {
  const [search, setSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [workflowFilter, setWorkflowFilter] = useState('all');

  // Add / Edit Contact Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [ctCompanyId, setCtCompanyId] = useState(companies[0]?.id || '');
  const [ctName, setCtName] = useState('');
  const [ctRole, setCtRole] = useState('');
  const [ctEmail, setCtEmail] = useState('');
  const [ctPhone, setCtPhone] = useState('');
  const [ctWhatsapp, setCtWhatsapp] = useState('');
  const [ctLinkedin, setCtLinkedin] = useState('');
  const [ctChannel, setCtChannel] = useState<Contact['preferred_channel']>('email');
  const [ctPrimary, setCtPrimary] = useState(false);
  const [ctNotes, setCtNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);

  const rows = useMemo<UnifiedContactRow[]>(() => {
    const out: UnifiedContactRow[] = [];
    const seenEmails = new Set<string>();
    const seenPartnerKeys = new Set<string>();

    const contactsByCompany = new Map<string, Contact[]>();
    for (const ct of contacts) {
      const list = contactsByCompany.get(ct.company_id) || [];
      list.push(ct);
      contactsByCompany.set(ct.company_id, list);
    }

    for (const ct of contacts) {
      const company = companyMap.get(ct.company_id);
      const wf = company
        ? getCompanyWorkflowInfo(company, opportunities, outreachLogs, partners)
        : null;
      const reach = company
        ? extractCompanyReachOptions(company, contactsByCompany.get(company.id) || [ct])
        : null;
      const emailClean = (ct.email || '').trim().toLowerCase();
      if (emailClean) seenEmails.add(emailClean);
      seenPartnerKeys.add(`${(company?.name || '').toLowerCase()}::${ct.full_name.trim().toLowerCase()}`);

      out.push({
        rowKey: `ct:${ct.id}`,
        source: 'contact',
        contact: ct,
        company,
        full_name: ct.full_name,
        role: ct.role || '',
        email: emailClean,
        phone: (ct.phone || '').trim(),
        whatsapp: (ct.whatsapp || '').trim(),
        linkedin_url: normalizeUrlSafe(ct.linkedin_url || ''),
        preferred_channel: ct.preferred_channel || 'email',
        is_primary: ct.is_primary,
        notes: ct.notes || '',
        contactFormUrl: reach?.contactForms[0]?.url || '',
        workflowLabel: wf?.label || 'Company List',
        workflowPillClass: wf?.pillClass || '',
        workflowBucket: wf?.bucket || 'company_list',
      });
    }

    // Also include partner contacts not already saved in contacts table
    for (const p of partners) {
      const pEmail = (p.contact_email || '').trim().toLowerCase();
      const pName = (p.contact_name || '').trim();
      if (!pEmail && !pName) continue;
      if (pEmail && seenEmails.has(pEmail)) continue;
      const key = `${p.partner_name.trim().toLowerCase()}::${pName.toLowerCase()}`;
      if (seenPartnerKeys.has(key)) continue;

      const linkedComp = p.company_id ? companyMap.get(p.company_id) : undefined;
      out.push({
        rowKey: `partner:${p.id}`,
        source: 'partner',
        partner: p,
        company: linkedComp,
        full_name: pName || `${p.partner_name} Contact`,
        role: 'Partner Contact',
        email: pEmail,
        phone: '',
        whatsapp: '',
        linkedin_url: '',
        preferred_channel: 'email',
        is_primary: true,
        notes: p.notes || '',
        contactFormUrl: '',
        workflowLabel: p.status === 'completed' || p.status === 'archived' ? 'Past Partner' : 'Active Partner',
        workflowPillClass: p.status === 'completed' || p.status === 'archived' ? '' : 'pill-ok',
        workflowBucket: p.status === 'completed' || p.status === 'archived' ? 'past_partner' : 'active_partner',
      });
    }

    return out.sort((a, b) => {
      if (a.is_primary !== b.is_primary) return Number(b.is_primary) - Number(a.is_primary);
      return a.full_name.localeCompare(b.full_name);
    });
  }, [contacts, companyMap, opportunities, outreachLogs, partners]);

  const stats = useMemo(() => {
    const total = rows.length;
    const withEmail = rows.filter((r) => Boolean(r.email)).length;
    const withPhoneOrWa = rows.filter((r) => Boolean(r.phone || r.whatsapp)).length;
    const withLinkedin = rows.filter((r) => Boolean(r.linkedin_url)).length;
    return { total, withEmail, withPhoneOrWa, withLinkedin };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (companyFilter !== 'all' && r.company?.id !== companyFilter) return false;
      if (channelFilter === 'has_email' && !r.email) return false;
      if (channelFilter === 'missing_email' && r.email) return false;
      if (channelFilter === 'has_phone' && !r.phone && !r.whatsapp) return false;
      if (channelFilter === 'has_linkedin' && !r.linkedin_url) return false;
      if (workflowFilter === 'company_list' && r.workflowBucket !== 'company_list') return false;
      if (workflowFilter === 'pipeline' && r.workflowBucket !== 'pipeline') return false;
      if (
        workflowFilter === 'outreach' &&
        r.workflowBucket !== 'outreach' &&
        r.workflowBucket !== 'failed_outreach'
      ) {
        return false;
      }
      if (
        workflowFilter === 'partner' &&
        r.workflowBucket !== 'active_partner' &&
        r.workflowBucket !== 'past_partner'
      ) {
        return false;
      }
      if (q) {
        const hay = [
          r.full_name,
          r.role,
          r.email,
          r.phone,
          r.whatsapp,
          r.linkedin_url,
          r.company?.name || r.partner?.partner_name || '',
          r.notes,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, search, companyFilter, channelFilter, workflowFilter]);

  function openAddModal(prefill?: { companyId?: string; name?: string; email?: string; role?: string }) {
    setEditingContact(null);
    setCtCompanyId(prefill?.companyId || companies[0]?.id || '');
    setCtName(prefill?.name || '');
    setCtRole(prefill?.role || '');
    setCtEmail(prefill?.email || '');
    setCtPhone('');
    setCtWhatsapp('');
    setCtLinkedin('');
    setCtChannel('email');
    setCtPrimary(false);
    setCtNotes('');
    setFormErr('');
    setModalOpen(true);
  }

  function openEditModal(ct: Contact) {
    setEditingContact(ct);
    setCtCompanyId(ct.company_id);
    setCtName(ct.full_name);
    setCtRole(ct.role || '');
    setCtEmail(ct.email || '');
    setCtPhone(ct.phone || '');
    setCtWhatsapp(ct.whatsapp || '');
    setCtLinkedin(ct.linkedin_url || '');
    setCtChannel(ct.preferred_channel || 'email');
    setCtPrimary(ct.is_primary);
    setCtNotes(ct.notes || '');
    setFormErr('');
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!ctCompanyId) {
      setFormErr('Please select a company for this contact.');
      return;
    }
    if (!ctName.trim()) {
      setFormErr('Full name is required.');
      return;
    }
    setSaving(true);
    setFormErr('');
    try {
      const payload: Partial<Contact> = {
        company_id: ctCompanyId,
        full_name: ctName.trim(),
        role: ctRole.trim(),
        email: ctEmail.trim().toLowerCase(),
        phone: ctPhone.trim(),
        whatsapp: ctWhatsapp.trim(),
        linkedin_url: ctLinkedin.trim(),
        preferred_channel: ctChannel,
        is_primary: ctPrimary,
        notes: ctNotes.trim(),
      };
      if (editingContact) {
        await onUpdateContact(editingContact.id, payload);
      } else {
        await onCreateContact(payload);
      }
      setModalOpen(false);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Failed to save contact.');
    } finally {
      setSaving(false);
    }
  }

  async function handleCopyText(val: string, label: string) {
    try {
      await navigator.clipboard.writeText(val);
      onToast(`Copied ${label}: ${val}`);
    } catch {
      onToast('Could not copy to clipboard.', true);
    }
  }

  function handleExportCsv() {
    const csv = toCsv(
      ['Name', 'Role', 'Company', 'Workflow', 'Email', 'Phone', 'WhatsApp', 'LinkedIn', 'Notes'],
      filtered.map((r) => [
        r.full_name,
        r.role,
        r.company?.name || r.partner?.partner_name || '',
        r.workflowLabel,
        r.email,
        r.phone,
        r.whatsapp,
        r.linkedin_url,
        r.notes,
      ])
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aces_contacts_directory.csv';
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Exported ${filtered.length} contact${filtered.length === 1 ? '' : 's'} to CSV.`);
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: 14,
          flexWrap: 'wrap',
          marginBottom: 16,
        }}
      >
        <div>
          <p className="kicker">
            <span className="kicker-muted">05 /</span> CONTACTS DIRECTORY
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            All people, emails &amp; <span className="serif">phone numbers.</span>
          </h2>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost" onClick={handleExportCsv}>
            <Download size={15} /> Export CSV
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openAddModal()}
            disabled={companies.length === 0}
            title={companies.length === 0 ? 'Add a company first' : 'Add a new person / contact'}
          >
            <Plus size={15} /> Add Contact
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="kpi-grid-4">
        <div className="kpi-card">
          <div className="kpi-label">Total Contacts</div>
          <div className="kpi-value">{stats.total}</div>
          <div className="kpi-sub">People across leads &amp; partners</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">With Email</div>
          <div className="kpi-value">{stats.withEmail}</div>
          <div className="kpi-sub">Ready for direct Gmail outreach</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">With Phone / WhatsApp</div>
          <div className="kpi-value">{stats.withPhoneOrWa}</div>
          <div className="kpi-sub">Tap-to-call &amp; WhatsApp links</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">With LinkedIn</div>
          <div className="kpi-value">{stats.withLinkedin}</div>
          <div className="kpi-sub">Direct social profile links</div>
        </div>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap">
          <Search size={14} />
          <input
            className="input"
            placeholder="Search person, email, phone, WhatsApp, company, role…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="select"
          value={companyFilter}
          onChange={(e) => setCompanyFilter(e.target.value)}
        >
          <option value="all">All companies</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
        >
          <option value="all">All contact channels</option>
          <option value="has_email">Has Email</option>
          <option value="missing_email">Missing Email</option>
          <option value="has_phone">Has Phone / WhatsApp</option>
          <option value="has_linkedin">Has LinkedIn</option>
        </select>
        <select
          className="select"
          value={workflowFilter}
          onChange={(e) => setWorkflowFilter(e.target.value)}
        >
          <option value="all">All workflow stages</option>
          <option value="company_list">Company List</option>
          <option value="pipeline">In Pipeline</option>
          <option value="outreach">In Outreach</option>
          <option value="partner">Partners</option>
        </select>
      </div>

      {/* Contacts Table */}
      {filtered.length === 0 ? (
        <section className="card card-pad" style={{ textAlign: 'center', padding: '40px 24px' }}>
          <Users size={32} style={{ color: 'var(--blue)', marginBottom: 10 }} />
          <h3 style={{ margin: '0 0 6px', fontSize: 18, color: 'var(--ink)' }}>
            {rows.length === 0 ? 'No contacts saved yet' : 'No contacts match your search'}
          </h3>
          <p className="muted" style={{ maxWidth: 460, margin: '0 auto 16px', fontSize: 13.5 }}>
            Add people with their emails, phone numbers, WhatsApp, and LinkedIn here — or use{' '}
            <strong>AI Find Contact Email / Form</strong> inside any outreach draft to automatically
            populate this directory.
          </p>
          {companies.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => openAddModal()}>
              <Plus size={15} /> Add Contact
            </button>
          )}
        </section>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Person &amp; Role</th>
                  <th>Company &amp; Stage</th>
                  <th>Email</th>
                  <th>Phone &amp; WhatsApp</th>
                  <th>LinkedIn / Links</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const waHref = row.whatsapp ? toWhatsAppLink(row.whatsapp) : '';
                  const companyLabel = row.company?.name || row.partner?.partner_name || '—';
                  const companyOpps = row.company
                    ? opportunities.filter((o) => o.company_id === row.company!.id)
                    : [];

                  return (
                    <tr key={row.rowKey}>
                      <td style={{ minWidth: 185 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ color: 'var(--ink)', fontSize: 13.5 }}>
                            {row.full_name}
                          </strong>
                          {row.is_primary && (
                            <span className="pill pill-blue" style={{ fontSize: 10 }}>
                              Primary
                            </span>
                          )}
                        </div>
                        {row.role && (
                          <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                            {row.role}
                          </div>
                        )}
                        <div style={{ marginTop: 4 }}>
                          <span className="pill" style={{ fontSize: 10.5 }}>
                            Prefers {CHANNEL_LABEL_MAP[row.preferred_channel]}
                          </span>
                        </div>
                      </td>

                      <td style={{ minWidth: 160 }}>
                        {row.company ? (
                          <button
                            type="button"
                            onClick={() => onOpenCompany(row.company!.id)}
                            style={{
                              border: 0,
                              background: 'none',
                              padding: 0,
                              cursor: 'pointer',
                              fontWeight: 700,
                              color: 'var(--blue)',
                              fontSize: 13,
                              textAlign: 'left',
                            }}
                          >
                            {companyLabel}
                          </button>
                        ) : (
                          <span style={{ fontWeight: 700, color: 'var(--ink)' }}>{companyLabel}</span>
                        )}
                        <div style={{ marginTop: 4 }}>
                          <span className={`pill ${row.workflowPillClass}`} style={{ fontSize: 10.5 }}>
                            {row.workflowLabel}
                          </span>
                        </div>
                      </td>

                      <td style={{ minWidth: 205 }}>
                        {row.email ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <a
                              href={buildGmailComposeUrl({ to: row.email })}
                              target="_blank"
                              rel="noreferrer"
                              className="mono"
                              style={{
                                color: 'var(--blue)',
                                fontSize: 12.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                              title="Open Gmail compose to this person"
                            >
                              <Mail size={12} /> {row.email}
                            </a>
                            <button
                              type="button"
                              className="reach-chip-icon"
                              onClick={() => handleCopyText(row.email, 'email')}
                              title="Copy email"
                            >
                              <Copy size={11} />
                            </button>
                          </div>
                        ) : (
                          <span className="muted" style={{ fontSize: 12 }}>
                            No email yet
                          </span>
                        )}
                      </td>

                      <td style={{ minWidth: 185 }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {row.phone && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <a
                                href={`tel:${row.phone.replace(/[^\d+]/g, '')}`}
                                className="mono"
                                style={{
                                  color: 'var(--ink)',
                                  fontSize: 12,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  textDecoration: 'none',
                                }}
                              >
                                <Phone size={11} style={{ color: 'var(--blue)' }} /> {row.phone}
                              </a>
                              <button
                                type="button"
                                className="reach-chip-icon"
                                onClick={() => handleCopyText(row.phone, 'phone')}
                                title="Copy phone number"
                              >
                                <Copy size={11} />
                              </button>
                            </div>
                          )}
                          {row.whatsapp && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              {waHref ? (
                                <a
                                  href={waHref}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mono"
                                  style={{
                                    color: 'var(--ok)',
                                    fontSize: 12,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                  }}
                                >
                                  <MessageCircle size={11} /> {row.whatsapp} ↗
                                </a>
                              ) : (
                                <span className="mono" style={{ fontSize: 12 }}>
                                  WA: {row.whatsapp}
                                </span>
                              )}
                              <button
                                type="button"
                                className="reach-chip-icon"
                                onClick={() => handleCopyText(row.whatsapp, 'WhatsApp')}
                                title="Copy WhatsApp number"
                              >
                                <Copy size={11} />
                              </button>
                            </div>
                          )}
                          {!row.phone && !row.whatsapp && (
                            <span className="muted" style={{ fontSize: 12 }}>
                              —
                            </span>
                          )}
                        </div>
                      </td>

                      <td style={{ minWidth: 145 }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {row.linkedin_url && (
                            <a
                              href={row.linkedin_url}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                color: 'var(--blue)',
                                fontSize: 12.5,
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              LinkedIn <ExternalLink size={11} />
                            </a>
                          )}
                          {row.contactFormUrl && (
                            <a
                              href={row.contactFormUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                color: 'var(--blue)',
                                fontSize: 12,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              <Globe size={11} /> Contact Form ↗
                            </a>
                          )}
                          {row.notes && (
                            <div
                              className="muted"
                              style={{
                                fontSize: 11.5,
                                maxWidth: 210,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={row.notes}
                            >
                              {row.notes}
                            </div>
                          )}
                        </div>
                      </td>

                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          {row.company && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ padding: '4px 8px', minHeight: 28, fontSize: 11.5 }}
                              onClick={() =>
                                onOpenComposer(
                                  row.company!.id,
                                  companyOpps[0]?.id,
                                  row.contact?.id
                                )
                              }
                              title={`Draft outreach for ${row.full_name}`}
                            >
                              <Send size={11} /> Draft
                            </button>
                          )}
                          {row.contact ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '4px 7px', minHeight: 28 }}
                                onClick={() => openEditModal(row.contact!)}
                                title="Edit contact"
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '4px 7px', minHeight: 28 }}
                                onClick={() => {
                                  if (window.confirm(`Delete contact "${row.full_name}"?`)) {
                                    onDeleteContact(row.contact!.id);
                                  }
                                }}
                                title="Delete contact"
                              >
                                <Trash2 size={12} />
                              </button>
                            </>
                          ) : (
                            row.company && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ padding: '4px 8px', minHeight: 28, fontSize: 11.5 }}
                                onClick={() =>
                                  openAddModal({
                                    companyId: row.company!.id,
                                    name: row.full_name,
                                    email: row.email,
                                    role: row.role,
                                  })
                                }
                                title="Save partner contact into Contacts directory"
                              >
                                <Plus size={11} /> Save
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Add / Edit Contact Modal */}
      {modalOpen && (
        <div className="overlay" onClick={() => setModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">
                  <Users size={13} /> CONTACTS DIRECTORY
                </p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  {editingContact ? `Edit Contact · ${editingContact.full_name}` : 'Add New Contact'}
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setModalOpen(false)}
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                {formErr && <div className="banner banner-danger">{formErr}</div>}

                <div className="form-grid">
                  <div className="field col-span-2">
                    <label>Company *</label>
                    <select
                      className="select"
                      required
                      disabled={Boolean(editingContact)}
                      value={ctCompanyId}
                      onChange={(e) => setCtCompanyId(e.target.value)}
                    >
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label>Full Name *</label>
                    <input
                      className="input"
                      required
                      placeholder="e.g. Jane Doe"
                      value={ctName}
                      onChange={(e) => setCtName(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Role / Title</label>
                    <input
                      className="input"
                      placeholder="e.g. Founder, CTO, Head of AI"
                      value={ctRole}
                      onChange={(e) => setCtRole(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Email Address</label>
                    <input
                      type="email"
                      className="input"
                      placeholder="jane@company.ai"
                      value={ctEmail}
                      onChange={(e) => setCtEmail(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Phone Number</label>
                    <input
                      className="input"
                      placeholder="+1 415 555 0199"
                      value={ctPhone}
                      onChange={(e) => setCtPhone(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>WhatsApp Number</label>
                    <input
                      className="input"
                      placeholder="+63 917 555 0199"
                      value={ctWhatsapp}
                      onChange={(e) => setCtWhatsapp(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>LinkedIn Profile URL</label>
                    <input
                      className="input"
                      placeholder="https://linkedin.com/in/..."
                      value={ctLinkedin}
                      onChange={(e) => setCtLinkedin(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Preferred Outreach Channel</label>
                    <select
                      className="select"
                      value={ctChannel}
                      onChange={(e) =>
                        setCtChannel(e.target.value as Contact['preferred_channel'])
                      }
                    >
                      <option value="email">Email</option>
                      <option value="linkedin">LinkedIn</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="call">Phone Call</option>
                      <option value="vendor_application">Vendor Portal / Form</option>
                    </select>
                  </div>

                  <div className="field" style={{ justifyContent: 'flex-end' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 18 }}>
                      <input
                        type="checkbox"
                        checked={ctPrimary}
                        onChange={(e) => setCtPrimary(e.target.checked)}
                      />
                      Primary decision-maker for company
                    </label>
                  </div>

                  <div className="field col-span-2">
                    <label>Notes (optional)</label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 72 }}
                      placeholder="Timezone, assistant contact, how you met, contact form notes…"
                      value={ctNotes}
                      onChange={(e) => setCtNotes(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="modal-foot">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : editingContact ? 'Save Changes' : 'Add Contact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
