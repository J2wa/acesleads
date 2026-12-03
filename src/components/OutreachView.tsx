'use client';

import React, { useMemo, useState } from 'react';
import { Check, Search, Sparkles } from 'lucide-react';
import {
  CHANNEL_LABEL_MAP,
  formatShortDate,
  OUTREACH_CHANNELS,
  REPLY_STATUSES,
} from '@/lib/constants';
import type {
  Company,
  Contact,
  OutreachLog,
  ReplyStatus,
  TeamMember,
} from '@/lib/types';

interface OutreachViewProps {
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  outreachLogs: OutreachLog[];
  onOpenCompany: (companyId: string) => void;
  onOpenComposer: (companyId?: string, opportunityId?: string) => void;
  onUpdateOutreach: (id: string, patch: Partial<OutreachLog>) => Promise<void>;
}

export default function OutreachView({
  team,
  companies,
  contacts,
  outreachLogs,
  onOpenCompany,
  onOpenComposer,
  onUpdateOutreach,
}: OutreachViewProps) {
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState('all');
  const [replyFilter, setReplyFilter] = useState('all');
  const [editingOutcomeId, setEditingOutcomeId] = useState<string | null>(null);
  const [outcomeDraft, setOutcomeDraft] = useState('');

  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);
  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const contactMap = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return outreachLogs.filter((l) => {
      if (channelFilter !== 'all' && l.channel !== channelFilter) return false;
      if (replyFilter === 'replied' && !l.replied) return false;
      if (replyFilter === 'awaiting' && l.replied) return false;
      if (q) {
        const companyName = companyMap.get(l.company_id)?.name.toLowerCase() || '';
        const contactName = l.contact_id ? contactMap.get(l.contact_id)?.full_name.toLowerCase() || '' : '';
        const hay = `${companyName} ${contactName} ${l.subject} ${l.pitch_summary} ${l.outcome}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [outreachLogs, channelFilter, replyFilter, search, companyMap, contactMap]);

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

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onOpenComposer(companies[0]?.id)}
        >
          <Sparkles size={15} /> Draft with Gemini / Log Outreach
        </button>
      </div>

      <div className="filter-bar">
        <div className="search-input-wrap">
          <Search size={14} />
          <input
            className="input"
            placeholder="Search company, contact, subject, outcome…"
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
      </div>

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
                    <span className="pill pill-blue">{CHANNEL_LABEL_MAP[log.channel]}</span>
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
                    {contact && (
                      <span style={{ fontSize: 13, color: 'var(--muted)' }}>
                        → {contact.full_name} {contact.email ? `(${contact.email})` : ''}
                      </span>
                    )}
                    <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      by <strong>{sender?.full_name || 'ACES Team'}</strong>
                    </span>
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
