'use client';

import React, { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Globe,
  Handshake,
  Mail,
  MailCheck,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import ReplyClassifierTool from './ReplyClassifierTool';
import {
  CHANNEL_LABEL_MAP,
  formatShortDate,
  OUTREACH_CHANNELS,
  REPLY_STATUSES,
  ROLE_LABELS,
} from '@/lib/constants';
import { findMatchingPartnerForCompany, isOutreachFailedOrArchived } from '@/lib/workflow';
import type {
  Company,
  Contact,
  Opportunity,
  OutreachChannel,
  OutreachLog,
  PartnerRecord,
  ReplyStatus,
  TeamMember,
  TemplateServiceLine,
} from '@/lib/types';

interface OutreachViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  partners: PartnerRecord[];
  hasGeminiKey: boolean;
  onOpenCompany: (companyId: string) => void;
  onOpenComposer: (
    companyId?: string,
    opportunityId?: string,
    initialDraft?: {
      channel?: OutreachChannel;
      subject?: string;
      body?: string;
      pitchSummary?: string;
      serviceLine?: TemplateServiceLine;
    }
  ) => void;
  onOpenExternalOutreach?: () => void;
  onConvertToPartner?: (company: Company, opportunityId?: string | null) => Promise<void>;
  onUpdateOutreach: (id: string, patch: Partial<OutreachLog>) => Promise<void>;
  onDeleteOutreach?: (id: string) => Promise<void>;
  onBatchDeleteOutreach?: (ids: string[]) => Promise<void>;
  onUpdateOpportunity?: (id: string, patch: Partial<Opportunity>) => Promise<void>;
  onBatchAssignOutreach: (ids: string[], ownerId: string | null) => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

export default function OutreachView({
  currentUser,
  team,
  companies,
  contacts,
  opportunities,
  outreachLogs,
  partners,
  hasGeminiKey,
  onOpenCompany,
  onOpenComposer,
  onOpenExternalOutreach,
  onConvertToPartner,
  onUpdateOutreach,
  onDeleteOutreach,
  onBatchDeleteOutreach,
  onUpdateOpportunity,
  onBatchAssignOutreach,
  onToast,
}: OutreachViewProps) {
  const [outreachTab, setOutreachTab] = useState<'active' | 'archived' | 'partner' | 'all'>('active');
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState('all');
  const [replyFilter, setReplyFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [fromEmailFilter, setFromEmailFilter] = useState('all');
  const [externalOnly, setExternalOnly] = useState(false);
  const [editingOutcomeId, setEditingOutcomeId] = useState<string | null>(null);
  const [outcomeDraft, setOutcomeDraft] = useState('');
  const [showReplyTool, setShowReplyTool] = useState(false);
  const [busyLogId, setBusyLogId] = useState<string | null>(null);

  // Batch selection & assignment
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchOwnerId, setBatchOwnerId] = useState<string>(currentUser.id);
  const [batchBusy, setBatchBusy] = useState(false);

  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const activeTeam = useMemo(() => team.filter((m) => m.active), [team]);
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);
  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const contactMap = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);

  const usedSenderEmails = useMemo(() => {
    const set = new Set<string>();
    for (const l of outreachLogs) {
      if (l.sent_from_email?.trim()) set.add(l.sent_from_email.trim().toLowerCase());
    }
    return Array.from(set).sort();
  }, [outreachLogs]);

  const tabCounts = useMemo(() => {
    let active = 0;
    let archived = 0;
    let partner = 0;
    for (const l of outreachLogs) {
      const comp = companyMap.get(l.company_id);
      const isPartner = comp ? Boolean(findMatchingPartnerForCompany(comp, partners)) : false;
      if (isPartner) {
        partner++;
      } else if (isOutreachFailedOrArchived(l)) {
        archived++;
      } else {
        active++;
      }
    }
    return { active, archived, partner, all: outreachLogs.length };
  }, [outreachLogs, companyMap, partners]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return outreachLogs.filter((l) => {
      const comp = companyMap.get(l.company_id);
      const isPartner = comp ? Boolean(findMatchingPartnerForCompany(comp, partners)) : false;
      const isFailed = isOutreachFailedOrArchived(l);
      if (outreachTab === 'active' && (isFailed || isPartner)) return false;
      if (outreachTab === 'archived' && (!isFailed || isPartner)) return false;
      if (outreachTab === 'partner' && !isPartner) return false;
      if (channelFilter !== 'all' && l.channel !== channelFilter) return false;
      if (replyFilter === 'replied' && !l.replied) return false;
      if (replyFilter === 'awaiting' && l.replied) return false;
      if (ownerFilter !== 'all' && (l.logged_by || '') !== ownerFilter) return false;
      if (fromEmailFilter !== 'all' && (l.sent_from_email || '').toLowerCase() !== fromEmailFilter) {
        return false;
      }
      if (externalOnly && !l.is_external) return false;
      if (q) {
        const companyName = comp?.name.toLowerCase() || '';
        const contactName = l.contact_id ? contactMap.get(l.contact_id)?.full_name.toLowerCase() || '' : '';
        const extraEmails = (l.recipient_emails || []).join(' ');
        const extraMethods = (l.contact_methods || []).map((m) => `${m.type} ${m.label || ''} ${m.value}`).join(' ');
        const hay = `${companyName} ${contactName} ${l.subject} ${l.pitch_summary} ${l.outcome} ${l.sent_from_email || ''} ${l.recipient_email || ''} ${extraEmails} ${extraMethods} ${l.external_source || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    outreachLogs,
    outreachTab,
    partners,
    channelFilter,
    replyFilter,
    ownerFilter,
    fromEmailFilter,
    externalOnly,
    search,
    companyMap,
    contactMap,
  ]);

  function canDeleteLog(log: OutreachLog): boolean {
    if (canAssign) return true;
    if (!log.logged_by) return true;
    return log.logged_by === currentUser.id;
  }

  const selectableFiltered = useMemo(
    () => filtered.filter((l) => canAssign || (!l.logged_by || l.logged_by === currentUser.id)),
    [filtered, canAssign, currentUser.id]
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    selectableFiltered.length > 0 && selectableFiltered.every((l) => selectedSet.has(l.id));

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableFiltered.map((l) => l.id));
    }
  }

  async function handleBatchAssign() {
    if (selectedIds.length === 0) return;
    setBatchBusy(true);
    try {
      await onBatchAssignOutreach(selectedIds, batchOwnerId || null);
      setSelectedIds([]);
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleBatchDelete() {
    if (!onBatchDeleteOutreach || selectedIds.length === 0) return;
    if (
      !window.confirm(
        `Permanently delete ${selectedIds.length} outreach entr${selectedIds.length === 1 ? 'y' : 'ies'}? This cannot be undone.`
      )
    ) {
      return;
    }
    setBatchBusy(true);
    try {
      await onBatchDeleteOutreach(selectedIds);
      setSelectedIds([]);
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleDeleteSingle(log: OutreachLog, companyName: string) {
    if (!onDeleteOutreach) return;
    if (
      !window.confirm(
        `Delete this ${CHANNEL_LABEL_MAP[log.channel]} outreach log for "${companyName}"? Use this if it was logged by mistake or before finishing.`
      )
    ) {
      return;
    }
    setBusyLogId(log.id);
    try {
      await onDeleteOutreach(log.id);
      setSelectedIds((prev) => prev.filter((x) => x !== log.id));
    } finally {
      setBusyLogId(null);
    }
  }

  async function handleStatusChange(log: OutreachLog, status: ReplyStatus) {
    await onUpdateOutreach(log.id, {
      reply_status: status,
      replied: status !== 'awaiting' && status !== 'no_response',
    });
  }

  async function saveOutcome(id: string) {
    await onUpdateOutreach(id, { outcome: outcomeDraft.trim() });
    setEditingOutcomeId(null);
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
            <span className="kicker-muted">05 /</span> SHARED OUTREACH HISTORY
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Every touchpoint, <span className="serif">one shared timeline.</span>
          </h2>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {onOpenExternalOutreach && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenExternalOutreach}
              title="Record outreach sent outside the website (Gmail, LinkedIn, WhatsApp, Contact Form, Events)"
            >
              <Globe size={15} /> Log External Outreach
            </button>
          )}
          <button
            type="button"
            className={`btn ${showReplyTool ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setShowReplyTool((v) => !v)}
          >
            <MailCheck size={15} /> Tool: Classify Inbound Reply
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onOpenComposer(companies[0]?.id)}
          >
            <Sparkles size={15} /> Draft with Gemini / Log Outreach
          </button>
        </div>
      </div>

      {showReplyTool && (
        <section className="card card-pad decision-panel" style={{ marginBottom: 16 }}>
          <ReplyClassifierTool
            companies={companies}
            contacts={contacts}
            opportunities={opportunities}
            outreachLogs={outreachLogs}
            hasGeminiKey={hasGeminiKey}
            onApplyClassification={async ({
              latestOutreachLogId,
              opportunityId,
              replyStatus,
              recommendedStage,
              nextAction,
              nextActionDate,
              outcome,
            }) => {
              if (latestOutreachLogId) {
                await onUpdateOutreach(latestOutreachLogId, {
                  reply_status: replyStatus,
                  replied: replyStatus !== 'no_response' && replyStatus !== 'awaiting',
                  outcome,
                });
              }
              if (opportunityId && onUpdateOpportunity) {
                await onUpdateOpportunity(opportunityId, {
                  stage: recommendedStage,
                  next_action: nextAction,
                  next_action_date: nextActionDate,
                });
              }
              onToast?.('Applied classified reply status & opportunity stage.');
            }}
            onOpenComposerWithDraft={(companyId, oppId, draft) =>
              onOpenComposer(companyId, oppId, draft)
            }
            onToast={onToast}
          />
        </section>
      )}

      {/* Outreach Outcome Tabs: Active vs Failed/Archived vs Converted to Partner */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: 14,
        }}
      >
        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${outreachTab === 'active' ? 'active' : ''}`}
            onClick={() => setOutreachTab('active')}
          >
            Active Outreach ({tabCounts.active})
          </button>
          <button
            type="button"
            className={`tab-btn ${outreachTab === 'archived' ? 'active' : ''}`}
            onClick={() => setOutreachTab('archived')}
          >
            <Archive size={12} style={{ marginRight: 5, verticalAlign: '-1px' }} />
            Failed / Archived ({tabCounts.archived})
          </button>
          <button
            type="button"
            className={`tab-btn ${outreachTab === 'partner' ? 'active' : ''}`}
            onClick={() => setOutreachTab('partner')}
          >
            <Handshake size={12} style={{ marginRight: 5, verticalAlign: '-1px' }} />
            Became Partner ({tabCounts.partner})
          </button>
          <button
            type="button"
            className={`tab-btn ${outreachTab === 'all' ? 'active' : ''}`}
            onClick={() => setOutreachTab('all')}
          >
            All ({tabCounts.all})
          </button>
        </div>
        <span className="muted" style={{ fontSize: 12 }}>
          Convert successful outreach to <strong>Partner</strong>, or archive unresponsive outreach to{' '}
          <strong>Failed / Archived</strong>.
        </span>
      </div>

      <div className="filter-bar">
        <div className="search-input-wrap">
          <Search size={14} />
          <input
            className="input"
            placeholder="Search company, contact, sender email, subject, outcome…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="select"
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
        >
          <option value="all">All channels</option>
          {OUTREACH_CHANNELS.map((ch) => (
            <option key={ch.id} value={ch.id}>
              {ch.label}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={replyFilter}
          onChange={(e) => setReplyFilter(e.target.value)}
        >
          <option value="all">All reply states</option>
          <option value="replied">Replied</option>
          <option value="awaiting">Awaiting / No reply</option>
        </select>
        <select
          className="select"
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
        >
          <option value="all">All assignees</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name} ({ROLE_LABELS[m.role]})
            </option>
          ))}
        </select>
        {usedSenderEmails.length > 0 && (
          <select
            className="select"
            value={fromEmailFilter}
            onChange={(e) => setFromEmailFilter(e.target.value)}
          >
            <option value="all">All sender emails</option>
            {usedSenderEmails.map((em) => (
              <option key={em} value={em}>
                From: {em}
              </option>
            ))}
          </select>
        )}
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 12.5,
            fontWeight: 600,
            color: 'var(--muted)',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={externalOnly}
            onChange={(e) => setExternalOnly(e.target.checked)}
          />
          External only
        </label>
        {selectableFiltered.length > 0 && (canAssign || Boolean(onBatchDeleteOutreach)) && (
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--muted)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleSelectAll}
            />
            Select all ({selectableFiltered.length})
          </label>
        )}
      </div>

      {/* Bulk Outreach Action Bar (Assign & Delete) */}
      {selectedIds.length > 0 && (
        <div
          className="banner"
          style={{
            marginBottom: 14,
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            background: 'var(--blue-soft)',
            borderColor: 'rgba(21, 72, 237, 0.25)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="pill pill-ink mono">{selectedIds.length} selected</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSelectedIds([])}
            >
              <X size={13} /> Clear
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {canAssign && (
              <>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>
                  Assign outreach to:
                </span>
                <select
                  className="select"
                  style={{ width: 230, padding: '6px 9px', fontSize: 12.5 }}
                  value={batchOwnerId}
                  onChange={(e) => setBatchOwnerId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {activeTeam.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name} ({ROLE_LABELS[m.role]})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={batchBusy}
                  onClick={handleBatchAssign}
                >
                  <UserCheck size={13} /> {batchBusy ? 'Assigning…' : 'Assign Selected'}
                </button>
              </>
            )}
            {onBatchDeleteOutreach && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={batchBusy}
                onClick={handleBatchDelete}
              >
                <Trash2 size={13} /> {batchBusy ? 'Deleting…' : `Delete Selected (${selectedIds.length})`}
              </button>
            )}
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="empty-state">
          <strong>No outreach entries found</strong>
          Draft a personalized email with Gemini or log a LinkedIn, WhatsApp, call, or vendor
          application touchpoint.
        </div>
      ) : (
        <div className="timeline">
          {filtered.map((log) => {
            const company = companyMap.get(log.company_id);
            const contact = log.contact_id ? contactMap.get(log.contact_id) : null;
            const sender = log.logged_by ? teamMap.get(log.logged_by) : null;
            const isEditing = editingOutcomeId === log.id;
            const canDeleteThis = canDeleteLog(log);

            return (
              <article key={log.id} className="timeline-item">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {(canAssign || (canDeleteThis && Boolean(onBatchDeleteOutreach))) && (
                      <input
                        type="checkbox"
                        aria-label={`Select outreach for ${company?.name || 'company'}`}
                        checked={selectedSet.has(log.id)}
                        onChange={() => toggleSelect(log.id)}
                      />
                    )}
                    <span className="pill pill-blue">{CHANNEL_LABEL_MAP[log.channel]}</span>
                    {log.is_external && (
                      <span className="pill pill-warn" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Globe size={11} /> External{log.external_source ? ` · ${log.external_source}` : ''}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenCompany(log.company_id)}
                      style={{
                        border: 0,
                        background: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        fontWeight: 700,
                        fontSize: 15,
                        color: 'var(--ink)',
                      }}
                    >
                      {company?.name || 'Unknown Company'}
                    </button>
                    {contact ? (
                      <span style={{ fontSize: 13, color: 'var(--muted)' }}>
                        → {contact.full_name} {contact.email ? `(${contact.email})` : ''}
                      </span>
                    ) : log.recipient_email ? (
                      <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                        → {log.recipient_email}
                      </span>
                    ) : null}
                    {log.sent_from_email && (
                      <span
                        className="pill mono"
                        style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        title="Email address used to send this outreach"
                      >
                        <Mail size={10} /> From: {log.sent_from_email}
                      </span>
                    )}
                    {canAssign ? (
                      <select
                        aria-label="Assign outreach owner"
                        className="select"
                        style={{ width: 195, padding: '4px 8px', fontSize: 12 }}
                        value={log.logged_by || ''}
                        onChange={(e) =>
                          onUpdateOutreach(log.id, { logged_by: e.target.value || null })
                        }
                      >
                        <option value="">Unassigned</option>
                        {activeTeam.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name} ({ROLE_LABELS[m.role]})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                        by <strong>{sender?.full_name || 'ACES Team'}</strong>
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <select
                      aria-label="Reply status"
                      className="select"
                      style={{ width: 170, padding: '5px 9px', fontSize: 12 }}
                      value={log.reply_status}
                      onChange={(e) => handleStatusChange(log, e.target.value as ReplyStatus)}
                    >
                      {REPLY_STATUSES.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {formatShortDate(log.sent_at)}
                    </span>
                  </div>
                </div>

                {((log.recipient_emails && log.recipient_emails.length > 1) ||
                  (log.contact_methods && log.contact_methods.length > 0)) && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>
                      Sent to / Methods:
                    </span>
                    {log.contact_methods && log.contact_methods.length > 0
                      ? log.contact_methods.map((m) => {
                          const isLink = /^https?:\/\//i.test(m.value);
                          return isLink ? (
                            <a
                              key={`${m.type}:${m.value}`}
                              href={m.value}
                              target="_blank"
                              rel="noreferrer"
                              className="pill pill-ok"
                              style={{ fontSize: 11, textDecoration: 'none' }}
                            >
                              {m.label || m.type.replace('_', ' ')} ↗
                            </a>
                          ) : (
                            <span
                              key={`${m.type}:${m.value}`}
                              className={`pill ${m.type === 'email' ? 'pill-blue mono' : 'mono'}`}
                              style={{ fontSize: 11 }}
                            >
                              {m.type !== 'email' ? `${m.label || m.type}: ` : ''}
                              {m.value}
                            </span>
                          );
                        })
                      : (log.recipient_emails || []).map((em) => (
                          <span key={em} className="pill pill-blue mono" style={{ fontSize: 11 }}>
                            {em}
                          </span>
                        ))}
                  </div>
                )}

                {log.subject && (
                  <div style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 14 }}>
                    {log.subject}
                  </div>
                )}

                <div style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>
                  <strong>Pitched:</strong> {log.pitch_summary}
                </div>

                {log.body && (
                  <details style={{ fontSize: 13, color: 'var(--muted)' }}>
                    <summary style={{ cursor: 'pointer', color: 'var(--blue)', fontWeight: 600 }}>
                      View full message
                    </summary>
                    <pre
                      style={{
                        margin: '8px 0 0',
                        padding: 12,
                        borderRadius: 10,
                        background: 'var(--paper)',
                        border: '1px solid var(--line)',
                        whiteSpace: 'pre-wrap',
                        fontFamily: 'var(--sans)',
                        color: 'var(--ink-2)',
                      }}
                    >
                      {log.body}
                    </pre>
                  </details>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    paddingTop: 6,
                    borderTop: '1px solid var(--line)',
                    flexWrap: 'wrap',
                  }}
                >
                  {isEditing ? (
                    <div style={{ display: 'flex', gap: 8, flex: 1 }}>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        placeholder="Record reply summary or what was agreed…"
                        value={outcomeDraft}
                        onChange={(e) => setOutcomeDraft(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => saveOutcome(log.id)}
                      >
                        <Check size={13} /> Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEditingOutcomeId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <div style={{ fontSize: 13, color: log.outcome ? 'var(--ok)' : 'var(--muted)' }}>
                        <strong>Outcome / Agreed:</strong>{' '}
                        {log.outcome || 'No reply outcome recorded yet'}
                        {log.archive_reason && (
                          <span className="pill pill-danger" style={{ marginLeft: 8, fontSize: 10.5 }}>
                            {log.archive_reason}
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setEditingOutcomeId(log.id);
                            setOutcomeDraft(log.outcome || '');
                          }}
                        >
                          {log.outcome ? 'Edit outcome' : 'Record reply / agreement'}
                        </button>

                        {company && onConvertToPartner && (
                          findMatchingPartnerForCompany(company, partners) ? (
                            <span className="pill pill-ok" style={{ fontSize: 11 }}>
                              <Handshake size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                              Partner ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ok btn-sm"
                              disabled={busyLogId === log.id}
                              onClick={async () => {
                                setBusyLogId(log.id);
                                try {
                                  await onConvertToPartner(company, log.opportunity_id);
                                } finally {
                                  setBusyLogId(null);
                                }
                              }}
                              title={`Outreach succeeded — convert ${company.name} into an Active Partner`}
                            >
                              <Handshake size={12} /> Convert to Partner
                            </button>
                          )
                        )}

                        {isOutreachFailedOrArchived(log) ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busyLogId === log.id}
                            onClick={async () => {
                              setBusyLogId(log.id);
                              try {
                                await onUpdateOutreach(log.id, {
                                  is_archived: false,
                                  archive_reason: '',
                                  reply_status:
                                    log.reply_status === 'no_response'
                                      ? 'awaiting'
                                      : log.reply_status,
                                });
                              } finally {
                                setBusyLogId(null);
                              }
                            }}
                          >
                            <RotateCcw size={12} /> Restore to Active
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busyLogId === log.id}
                            onClick={async () => {
                              setBusyLogId(log.id);
                              try {
                                await onUpdateOutreach(log.id, {
                                  is_archived: true,
                                  archive_reason: 'Failed / Archived Outreach',
                                  reply_status:
                                    log.reply_status === 'awaiting'
                                      ? 'no_response'
                                      : log.reply_status,
                                  replied: false,
                                });
                              } finally {
                                setBusyLogId(null);
                              }
                            }}
                            title="Move unresponsive or unsuccessful outreach to Failed / Archived Outreach"
                          >
                            <Archive size={12} /> Failed / Archive
                          </button>
                        )}
                        {onDeleteOutreach && canDeleteThis && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={busyLogId === log.id}
                            onClick={() => handleDeleteSingle(log, company?.name || 'Unknown Company')}
                            title="Permanently delete this outreach entry (e.g. logged by mistake or unfinished)"
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
