'use client';

import React, { useMemo, useState } from 'react';
import { Check, Globe, Mail, MailCheck, Search, Sparkles, UserCheck, X } from 'lucide-react';
import ReplyClassifierTool from './ReplyClassifierTool';
import {
  CHANNEL_LABEL_MAP,
  formatShortDate,
  OUTREACH_CHANNELS,
  REPLY_STATUSES,
  ROLE_LABELS,
} from '@/lib/constants';
import type {
  Company,
  Contact,
  Opportunity,
  OutreachChannel,
  OutreachLog,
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
  onUpdateOutreach: (id: string, patch: Partial<OutreachLog>) => Promise<void>;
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
  hasGeminiKey,
  onOpenCompany,
  onOpenComposer,
  onOpenExternalOutreach,
  onUpdateOutreach,
  onUpdateOpportunity,
  onBatchAssignOutreach,
  onToast,
}: OutreachViewProps) {
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState('all');
  const [replyFilter, setReplyFilter] = useState('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [fromEmailFilter, setFromEmailFilter] = useState('all');
  const [externalOnly, setExternalOnly] = useState(false);
  const [editingOutcomeId, setEditingOutcomeId] = useState<string | null>(null);
  const [outcomeDraft, setOutcomeDraft] = useState('');
  const [showReplyTool, setShowReplyTool] = useState(false);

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return outreachLogs.filter((l) => {
      if (channelFilter !== 'all' && l.channel !== channelFilter) return false;
      if (replyFilter === 'replied' && !l.replied) return false;
      if (replyFilter === 'awaiting' && l.replied) return false;
      if (ownerFilter !== 'all' && (l.logged_by || '') !== ownerFilter) return false;
      if (fromEmailFilter !== 'all' && (l.sent_from_email || '').toLowerCase() !== fromEmailFilter) {
        return false;
      }
      if (externalOnly && !l.is_external) return false;
      if (q) {
        const companyName = companyMap.get(l.company_id)?.name.toLowerCase() || '';
        const contactName = l.contact_id ? contactMap.get(l.contact_id)?.full_name.toLowerCase() || '' : '';
        const hay = `${companyName} ${contactName} ${l.subject} ${l.pitch_summary} ${l.outcome} ${l.sent_from_email || ''} ${l.recipient_email || ''} ${l.external_source || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    outreachLogs,
    channelFilter,
    replyFilter,
    ownerFilter,
    fromEmailFilter,
    externalOnly,
    search,
    companyMap,
    contactMap,
  ]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((l) => selectedSet.has(l.id));

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((l) => l.id));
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
        {canAssign && filtered.length > 0 && (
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
            Select all ({filtered.length})
          </label>
        )}
      </div>

      {/* Bulk Assign Outreach Bar (Admins & Managers) */}
      {canAssign && selectedIds.length > 0 && (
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
                    {canAssign && (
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
                      </div>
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
