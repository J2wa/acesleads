'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Plus,
  Radar,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  formatRelativeDate,
  SERVICE_LINE_MAP,
  SERVICE_LINES,
} from '@/lib/constants';
import type {
  DiscoveryAlert,
  DiscoveryMatch,
  ServiceLine,
  TeamMember,
} from '@/lib/types';

interface DiscoveryViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  alerts: DiscoveryAlert[];
  matches: DiscoveryMatch[];
  hasGeminiKey: boolean;
  onDiscoveryAction: (payload: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onToast: (msg: string, isError?: boolean) => void;
}

export default function DiscoveryView({
  currentUser,
  team,
  alerts,
  matches,
  hasGeminiKey,
  onDiscoveryAction,
  onToast,
}: DiscoveryViewProps) {
  const [name, setName] = useState('');
  const [keywords, setKeywords] = useState('');
  const [serviceLine, setServiceLine] = useState<ServiceLine>('annotation_data');
  const [tab, setTab] = useState<'pending' | 'qualified' | 'dismissed'>('pending');
  const [runningAlertId, setRunningAlertId] = useState<string | null>(null);
  const [assignOwnerMap, setAssignOwnerMap] = useState<Record<string, string>>({});
  const [showManualMatch, setShowManualMatch] = useState(false);

  // Manual signal match form
  const [mCompany, setMCompany] = useState('');
  const [mWebsite, setMWebsite] = useState('');
  const [mSourceUrl, setMSourceUrl] = useState('');
  const [mSignal, setMSignal] = useState('');
  const [mService, setMService] = useState<ServiceLine>('annotation_data');

  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';

  const visibleMatches = useMemo(
    () => matches.filter((m) => m.status === tab),
    [matches, tab]
  );

  async function handleCreateAlert(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !keywords.trim()) return;
    await onDiscoveryAction({
      action: 'create_alert',
      name: name.trim(),
      query_keywords: keywords.trim(),
      service_line: serviceLine,
    });
    setName('');
    setKeywords('');
    onToast('Saved new prospect discovery alert.');
  }

  async function handleRunAlert(alert: DiscoveryAlert) {
    setRunningAlertId(alert.id);
    try {
      const res = await onDiscoveryAction({
        action: 'run_alert',
        alert_id: alert.id,
      });
      const count = Number(res.count || 0);
      onToast(
        count > 0
          ? `Added ${count} new signal match${count === 1 ? '' : 'es'} to the review queue.`
          : 'Scan finished — no new unique domains found.'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Discovery scan failed.', true);
    } finally {
      setRunningAlertId(null);
    }
  }

  async function handleAddManualMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!mCompany.trim() || !mSignal.trim()) return;
    await onDiscoveryAction({
      action: 'add_match',
      company_name: mCompany.trim(),
      website: mWebsite.trim(),
      source_url: mSourceUrl.trim(),
      buying_signal: mSignal.trim(),
      service_line: mService,
    });
    setMCompany('');
    setMWebsite('');
    setMSourceUrl('');
    setMSignal('');
    setShowManualMatch(false);
    setTab('pending');
    onToast('Added signal to discovery review queue.');
  }

  async function handleQualify(match: DiscoveryMatch) {
    const chosenOwner = assignOwnerMap[match.id] || currentUser.id;
    await onDiscoveryAction({
      action: 'qualify_match',
      match_id: match.id,
      owner_id: canAssign ? chosenOwner : currentUser.id,
    });
    onToast(`Qualified "${match.company_name}" → added Company & Qualified Opportunity.`);
  }

  async function handleDismiss(match: DiscoveryMatch) {
    await onDiscoveryAction({
      action: 'dismiss_match',
      match_id: match.id,
    });
    onToast(`Dismissed "${match.company_name}".`);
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
            <span className="kicker-muted">06 /</span> PROSPECT DISCOVERY ALERTS
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Buying signals &amp; <span className="serif">review queue.</span>
          </h2>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setShowManualMatch((v) => !v)}
        >
          <Plus size={14} /> Add Signal to Queue
        </button>
      </div>

      {!hasGeminiKey && (
        <div className="banner banner-warn" style={{ marginBottom: 16 }}>
          <span>
            Add a <strong>Gemini API key</strong> in <strong>Team &amp; Settings</strong> to run
            automated Gemini discovery scans on your saved alerts. You can still manage saved
            alerts and manually add signals to the review queue now.
          </span>
        </div>
      )}

      {showManualMatch && (
        <form
          onSubmit={handleAddManualMatch}
          className="card card-pad"
          style={{ marginBottom: 18, background: 'var(--blue-tint)' }}
        >
          <p className="kicker" style={{ marginBottom: 10 }}>
            ADD DISCOVERED SIGNAL TO REVIEW QUEUE
          </p>
          <div className="form-grid">
            <input
              className="input"
              required
              placeholder="Company name *"
              value={mCompany}
              onChange={(e) => setMCompany(e.target.value)}
            />
            <input
              className="input"
              placeholder="Website (https://...)"
              value={mWebsite}
              onChange={(e) => setMWebsite(e.target.value)}
            />
            <input
              className="input"
              placeholder="Signal source URL (RFP, hiring post, LinkedIn)"
              value={mSourceUrl}
              onChange={(e) => setMSourceUrl(e.target.value)}
            />
            <select
              className="select"
              value={mService}
              onChange={(e) => setMService(e.target.value as ServiceLine)}
            >
              {SERVICE_LINES.map((sl) => (
                <option key={sl.id} value={sl.id}>
                  {sl.label}
                </option>
              ))}
            </select>
            <input
              className="input col-span-2"
              required
              placeholder="Buying signal (e.g. Open call for egocentric data collection partner) *"
              value={mSignal}
              onChange={(e) => setMSignal(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowManualMatch(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm">
              Add to Review Queue
            </button>
          </div>
        </form>
      )}

      <div className="split-wide">
        {/* Review Queue */}
        <section className="card">
          <div className="card-head">
            <h3 className="card-title">Discovery Review Queue</h3>
            <div className="tabs">
              <button
                type="button"
                className={`tab-btn ${tab === 'pending' ? 'active' : ''}`}
                onClick={() => setTab('pending')}
              >
                Pending ({matches.filter((m) => m.status === 'pending').length})
              </button>
              <button
                type="button"
                className={`tab-btn ${tab === 'qualified' ? 'active' : ''}`}
                onClick={() => setTab('qualified')}
              >
                Qualified ({matches.filter((m) => m.status === 'qualified').length})
              </button>
              <button
                type="button"
                className={`tab-btn ${tab === 'dismissed' ? 'active' : ''}`}
                onClick={() => setTab('dismissed')}
              >
                Dismissed ({matches.filter((m) => m.status === 'dismissed').length})
              </button>
            </div>
          </div>

          {visibleMatches.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)' }}>
              No {tab} discovery matches. Run a Gemini scan on any saved alert to populate fresh leads.
            </div>
          ) : (
            <div>
              {visibleMatches.map((m) => (
                <div
                  key={m.id}
                  style={{
                    padding: '16px 20px',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                      alignItems: 'center',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15, color: 'var(--ink)' }}>{m.company_name}</strong>
                      {m.domain && (
                        <a
                          href={m.website || `https://${m.domain}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mono"
                          style={{ fontSize: 12, color: 'var(--blue)', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                        >
                          {m.domain} <ExternalLink size={11} />
                        </a>
                      )}
                      <span className="pill pill-blue">
                        {SERVICE_LINE_MAP[m.service_line]?.shortLabel}
                      </span>
                    </div>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {formatRelativeDate(m.created_at)}
                    </span>
                  </div>

                  <div style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>
                    <strong>Signal:</strong> {m.buying_signal}
                  </div>
                  {m.snippet && (
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{m.snippet}</div>
                  )}

                  {m.status === 'pending' && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        paddingTop: 6,
                      }}
                    >
                      {canAssign ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>Assign to:</span>
                          <select
                            className="select"
                            style={{ width: 175, padding: '5px 8px', fontSize: 12 }}
                            value={assignOwnerMap[m.id] || currentUser.id}
                            onChange={(e) =>
                              setAssignOwnerMap((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                          >
                            {team
                              .filter((t) => t.active)
                              .map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.full_name}
                                </option>
                              ))}
                          </select>
                        </div>
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                          Qualifying assigns this lead to you
                        </span>
                      )}

                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleDismiss(m)}
                        >
                          <XCircle size={13} /> Dismiss
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleQualify(m)}
                        >
                          <CheckCircle2 size={13} /> Qualify &amp; Assign
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Saved Alerts Sidebar */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card card-pad">
            <h3 className="card-title" style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 7 }}>
              <Radar size={16} style={{ color: 'var(--blue)' }} /> Save New Discovery Alert
            </h3>
            <form onSubmit={handleCreateAlert} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="field">
                <label>Alert Name</label>
                <input
                  className="input"
                  required
                  placeholder="e.g. Egocentric Video Data Calls"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Signal Keywords</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 68 }}
                  required
                  placeholder='e.g. "annotation vendor needed" OR "egocentric data collection"'
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Target ACES Service Line</label>
                <select
                  className="select"
                  value={serviceLine}
                  onChange={(e) => setServiceLine(e.target.value as ServiceLine)}
                >
                  {SERVICE_LINES.map((sl) => (
                    <option key={sl.id} value={sl.id}>
                      {sl.label}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={14} /> Save Alert
              </button>
            </form>
          </section>

          <section className="card">
            <div className="card-head">
              <h3 className="card-title">Saved Signal Searches ({alerts.length})</h3>
            </div>
            <div>
              {alerts.map((al) => (
                <div
                  key={al.id}
                  style={{
                    padding: '13px 16px',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ color: 'var(--ink)', fontSize: 13.5 }}>{al.name}</strong>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: 4, minHeight: 24 }}
                      onClick={() =>
                        onDiscoveryAction({ action: 'delete_alert', alert_id: al.id })
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                    {al.query_keywords}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginTop: 4,
                    }}
                  >
                    <span className="pill pill-blue" style={{ fontSize: 10.5 }}>
                      {SERVICE_LINE_MAP[al.service_line]?.shortLabel}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={runningAlertId === al.id}
                      onClick={() => handleRunAlert(al)}
                    >
                      <Sparkles size={12} />{' '}
                      {runningAlertId === al.id ? 'Scanning…' : 'Run Gemini Scan'}
                    </button>
                  </div>
                  {al.last_run_at && (
                    <div style={{ fontSize: 11, color: 'var(--muted-2)' }}>
                      Last scanned {formatRelativeDate(al.last_run_at)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
