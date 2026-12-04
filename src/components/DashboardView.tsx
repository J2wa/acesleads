'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { AlertTriangle, Clock, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import {
  ACTIVE_STAGES,
  daysBetween,
  formatCurrency,
  isPaused,
  LEAD_SOURCES,
  SERVICE_LINES,
  STAGE_LABEL_MAP,
} from '@/lib/constants';
import type {
  Company,
  Opportunity,
  OutreachChannel,
  OutreachLog,
  ServiceLine,
  StaleDealRescueDraft,
  TeamMember,
  TemplateServiceLine,
} from '@/lib/types';

interface DashboardViewProps {
  team: TeamMember[];
  companies: Company[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  staleStageDays: number;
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
  onToast?: (msg: string, isError?: boolean) => void;
}

export default function DashboardView({
  team,
  companies,
  opportunities,
  outreachLogs,
  staleStageDays,
  hasGeminiKey,
  onOpenCompany,
  onOpenComposer,
  onToast,
}: DashboardViewProps) {
  const [rescuingOppId, setRescuingOppId] = useState<string | null>(null);
  const [dateRange, setDateRange] = useState<'7' | '30' | '90' | 'all'>('30');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');

  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);
  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);

  const inDateRange = useCallback(
    (iso: string) => {
      if (dateRange === 'all') return true;
      return daysBetween(iso) <= Number(dateRange);
    },
    [dateRange]
  );

  const filteredCompanies = useMemo(() => {
    return companies.filter((c) => {
      if (!inDateRange(c.created_at)) return false;
      if (ownerFilter !== 'all' && c.owner_id !== ownerFilter) return false;
      if (sourceFilter !== 'all' && c.source !== sourceFilter) return false;
      if (serviceFilter !== 'all' && !c.service_fit.includes(serviceFilter as ServiceLine)) {
        return false;
      }
      return true;
    });
  }, [companies, inDateRange, ownerFilter, sourceFilter, serviceFilter]);

  const filteredOpps = useMemo(() => {
    return opportunities.filter((o) => {
      if (!inDateRange(o.created_at)) return false;
      if (ownerFilter !== 'all' && o.owner_id !== ownerFilter) return false;
      if (serviceFilter !== 'all' && o.service_line !== serviceFilter) return false;
      if (sourceFilter !== 'all' && o.source !== sourceFilter) return false;
      return true;
    });
  }, [opportunities, inDateRange, ownerFilter, serviceFilter, sourceFilter]);

  const filteredOutreach = useMemo(() => {
    const companyIds = new Set(filteredCompanies.map((c) => c.id));
    return outreachLogs.filter((l) => {
      if (!inDateRange(l.sent_at)) return false;
      if (ownerFilter !== 'all' && l.logged_by !== ownerFilter) return false;
      if (serviceFilter !== 'all' || sourceFilter !== 'all') {
        if (!companyIds.has(l.company_id)) return false;
      }
      return true;
    });
  }, [outreachLogs, filteredCompanies, inDateRange, ownerFilter, serviceFilter, sourceFilter]);

  const kpis = useMemo(() => {
    const prospectsAdded = filteredCompanies.length;
    const companiesContacted = new Set(filteredOutreach.map((l) => l.company_id)).size;
    const totalOutreach = filteredOutreach.length;
    const replies = filteredOutreach.filter((l) => l.replied).length;
    const replyRate = totalOutreach > 0 ? Math.round((replies / totalOutreach) * 100) : 0;
    const meetings = filteredOutreach.filter(
      (l) => l.channel === 'meeting' || l.reply_status === 'meeting_booked'
    ).length;
    const pilots = filteredOpps.filter((o) => o.stage === 'proposal_pilot').length;
    const wins = filteredOpps.filter((o) => o.stage === 'won');
    const wonValue = wins.reduce((sum, o) => sum + o.estimated_value, 0);
    const activePipelineValue = filteredOpps
      .filter((o) => ACTIVE_STAGES.includes(o.stage))
      .reduce((sum, o) => sum + o.estimated_value, 0);

    return {
      prospectsAdded,
      companiesContacted,
      replies,
      replyRate,
      meetings,
      pilots,
      winsCount: wins.length,
      wonValue,
      activePipelineValue,
    };
  }, [filteredCompanies, filteredOutreach, filteredOpps]);

  // Pipeline Hygiene Alerts (always inspected across all active opportunities)
  const hygiene = useMemo(() => {
    const activeOpps = opportunities.filter((o) => ACTIVE_STAGES.includes(o.stage));
    const missingNextStep = activeOpps.filter(
      (o) => !isPaused(o.paused_until) && (!o.owner_id || !o.next_action?.trim() || !o.next_action_date)
    );
    const staleInStage = activeOpps.filter(
      (o) => !isPaused(o.paused_until) && daysBetween(o.stage_entered_at) >= staleStageDays
    );
    const unassignedCompanies = companies.filter((c) => !c.owner_id);
    return { missingNextStep, staleInStage, unassignedCompanies };
  }, [opportunities, companies, staleStageDays]);

  const byOwner = useMemo(() => {
    return team
      .filter((m) => m.active)
      .map((member) => {
        const opps = filteredOpps.filter((o) => o.owner_id === member.id);
        const activeVal = opps
          .filter((o) => ACTIVE_STAGES.includes(o.stage))
          .reduce((s, o) => s + o.estimated_value, 0);
        const logs = filteredOutreach.filter((l) => l.logged_by === member.id);
        const replies = logs.filter((l) => l.replied).length;
        const pilots = opps.filter((o) => o.stage === 'proposal_pilot').length;
        const wins = opps.filter((o) => o.stage === 'won').length;
        return {
          member,
          oppsCount: opps.length,
          activeVal,
          outreachCount: logs.length,
          replies,
          pilots,
          wins,
        };
      });
  }, [team, filteredOpps, filteredOutreach]);

  const byServiceLine = useMemo(() => {
    const maxVal = Math.max(
      1,
      ...SERVICE_LINES.map((sl) =>
        filteredOpps
          .filter((o) => o.service_line === sl.id && o.stage !== 'lost')
          .reduce((s, o) => s + o.estimated_value, 0)
      )
    );
    return SERVICE_LINES.map((sl) => {
      const opps = filteredOpps.filter((o) => o.service_line === sl.id);
      const value = opps
        .filter((o) => o.stage !== 'lost')
        .reduce((s, o) => s + o.estimated_value, 0);
      const pilots = opps.filter((o) => o.stage === 'proposal_pilot').length;
      const wins = opps.filter((o) => o.stage === 'won').length;
      return { ...sl, count: opps.length, value, pilots, wins, pct: Math.round((value / maxVal) * 100) };
    });
  }, [filteredOpps]);

  const bySource = useMemo(() => {
    const map = new Map<string, { prospects: number; opps: number; pilots: number; wins: number; value: number }>();
    for (const c of filteredCompanies) {
      const cur = map.get(c.source) || { prospects: 0, opps: 0, pilots: 0, wins: 0, value: 0 };
      cur.prospects++;
      map.set(c.source, cur);
    }
    for (const o of filteredOpps) {
      const cur = map.get(o.source) || { prospects: 0, opps: 0, pilots: 0, wins: 0, value: 0 };
      cur.opps++;
      if (o.stage === 'proposal_pilot') cur.pilots++;
      if (o.stage === 'won') cur.wins++;
      if (o.stage !== 'lost') cur.value += o.estimated_value;
      map.set(o.source, cur);
    }
    return Array.from(map.entries())
      .map(([source, stats]) => ({ source, ...stats }))
      .sort((a, b) => b.value - a.value || b.prospects - a.prospects);
  }, [filteredCompanies, filteredOpps]);

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <p className="kicker">
          <span className="kicker-muted">02 /</span> MANAGEMENT DASHBOARD
        </p>
        <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
          Pipeline visibility &amp; <span className="serif">conversion signals.</span>
        </h2>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <select
          className="select"
          value={dateRange}
          onChange={(e) => setDateRange(e.target.value as '7' | '30' | '90' | 'all')}
        >
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="all">All time</option>
        </select>

        <select
          className="select"
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
        >
          <option value="all">All owners</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
        >
          <option value="all">All ACES service lines</option>
          {SERVICE_LINES.map((sl) => (
            <option key={sl.id} value={sl.id}>
              {sl.label}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
        >
          <option value="all">All sources</option>
          {LEAD_SOURCES.map((src) => (
            <option key={src} value={src}>
              {src}
            </option>
          ))}
        </select>
      </div>

      {/* Funnel KPI Row */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Prospects Added</div>
          <div className="kpi-value">{kpis.prospectsAdded}</div>
          <div className="kpi-sub">Tracked companies</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Contacted</div>
          <div className="kpi-value">{kpis.companiesContacted}</div>
          <div className="kpi-sub">Unique companies</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Replies</div>
          <div className="kpi-value" style={{ color: 'var(--blue)' }}>
            {kpis.replies}
          </div>
          <div className="kpi-sub">{kpis.replyRate}% reply rate</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Meetings</div>
          <div className="kpi-value">{kpis.meetings}</div>
          <div className="kpi-sub">Calls &amp; booked intros</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Pilots / Proposals</div>
          <div className="kpi-value" style={{ color: 'var(--blue)' }}>
            {kpis.pilots}
          </div>
          <div className="kpi-sub">{formatCurrency(kpis.activePipelineValue)} active</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Signed Wins</div>
          <div className="kpi-value" style={{ color: 'var(--ok)' }}>
            {kpis.winsCount}
          </div>
          <div className="kpi-sub">{formatCurrency(kpis.wonValue)} won</div>
        </div>
      </div>

      {/* Pipeline Hygiene Watchlist */}
      <div className="split-2" style={{ marginBottom: 18 }}>
        <section className="card">
          <div className="card-head">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={16} style={{ color: 'var(--danger)' }} /> Missing Owner or Next Action (
              {hygiene.missingNextStep.length})
            </h3>
            <span className="pill pill-danger">Hygiene Alert</span>
          </div>
          {hygiene.missingNextStep.length === 0 ? (
            <div style={{ padding: '18px 20px', color: 'var(--ok)', fontSize: 13.5, fontWeight: 600 }}>
              Every active opportunity has an assigned owner and dated next step.
            </div>
          ) : (
            <div>
              {hygiene.missingNextStep.map((opp) => {
                const company = companyMap.get(opp.company_id);
                const owner = opp.owner_id ? teamMap.get(opp.owner_id) : null;
                return (
                  <div
                    key={opp.id}
                    onClick={() => onOpenCompany(opp.company_id)}
                    style={{
                      padding: '12px 18px',
                      borderBottom: '1px solid var(--line)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      cursor: 'pointer',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 13.5 }}>
                        {company?.name} — {opp.title}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        Stage: {STAGE_LABEL_MAP[opp.stage]} · Owner: {owner?.full_name || 'Unassigned'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="pill pill-warn">No next step</span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={!hasGeminiKey || rescuingOppId === opp.id}
                        onClick={async (e) => {
                          e.stopPropagation();
                          setRescuingOppId(opp.id);
                          try {
                            const res = await fetch('/api/ai/stale-rescue', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ opportunity_id: opp.id }),
                            });
                            const json = (await res.json().catch(() => ({}))) as {
                              draft?: StaleDealRescueDraft;
                              error?: string;
                            };
                            if (!res.ok || !json.draft) {
                              throw new Error(json.error || 'Could not generate rescue bump.');
                            }
                            onOpenComposer(opp.company_id, opp.id, {
                              channel: 'email',
                              subject: json.draft.subject,
                              body: json.draft.body,
                              pitchSummary: json.draft.pitch_summary,
                              serviceLine: opp.service_line,
                            });
                            onToast?.(
                              `Drafted rescue bump for ${company?.name || 'lead'} (${json.draft.model})`
                            );
                          } catch (err) {
                            onToast?.(
                              err instanceof Error ? err.message : 'Failed to draft rescue bump.',
                              true
                            );
                          } finally {
                            setRescuingOppId(null);
                          }
                        }}
                      >
                        {rescuingOppId === opp.id ? (
                          <RefreshCw size={12} className="spin" />
                        ) : (
                          <Sparkles size={12} />
                        )}{' '}
                        Tool: Rescue Bump
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clock size={16} style={{ color: 'var(--warn)' }} /> Sitting Too Long in Stage (&ge;
              {staleStageDays}d) ({hygiene.staleInStage.length})
            </h3>
            <span className="pill pill-warn">Tool · Stale Rescue</span>
          </div>
          {hygiene.staleInStage.length === 0 ? (
            <div style={{ padding: '18px 20px', color: 'var(--ok)', fontSize: 13.5, fontWeight: 600 }}>
              No active opportunities are stuck past {staleStageDays} days.
            </div>
          ) : (
            <div>
              {hygiene.staleInStage.map((opp) => {
                const company = companyMap.get(opp.company_id);
                const owner = opp.owner_id ? teamMap.get(opp.owner_id) : null;
                const days = daysBetween(opp.stage_entered_at);
                return (
                  <div
                    key={opp.id}
                    onClick={() => onOpenCompany(opp.company_id)}
                    style={{
                      padding: '12px 18px',
                      borderBottom: '1px solid var(--line)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      cursor: 'pointer',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 13.5 }}>
                        {company?.name} — {opp.title}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {STAGE_LABEL_MAP[opp.stage]} · Owner: {owner?.full_name || 'Unassigned'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="pill pill-danger mono">{days}d stuck</span>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!hasGeminiKey || rescuingOppId === opp.id}
                        onClick={async (e) => {
                          e.stopPropagation();
                          setRescuingOppId(opp.id);
                          try {
                            const res = await fetch('/api/ai/stale-rescue', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ opportunity_id: opp.id }),
                            });
                            const json = (await res.json().catch(() => ({}))) as {
                              draft?: StaleDealRescueDraft;
                              error?: string;
                            };
                            if (!res.ok || !json.draft) {
                              throw new Error(json.error || 'Could not generate rescue bump.');
                            }
                            onOpenComposer(opp.company_id, opp.id, {
                              channel: 'email',
                              subject: json.draft.subject,
                              body: json.draft.body,
                              pitchSummary: json.draft.pitch_summary,
                              serviceLine: opp.service_line,
                            });
                            onToast?.(
                              `Drafted re-engagement bump for ${company?.name || 'lead'} (${json.draft.model})`
                            );
                          } catch (err) {
                            onToast?.(
                              err instanceof Error ? err.message : 'Failed to draft rescue bump.',
                              true
                            );
                          } finally {
                            setRescuingOppId(null);
                          }
                        }}
                      >
                        {rescuingOppId === opp.id ? (
                          <RefreshCw size={12} className="spin" />
                        ) : (
                          <Sparkles size={12} />
                        )}{' '}
                        Tool: Rescue Bump
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Breakdowns: Service Line + Owner */}
      <div className="split-2" style={{ marginBottom: 18 }}>
        <section className="card">
          <div className="card-head">
            <h3 className="card-title">Pipeline by ACES Service Line</h3>
          </div>
          <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {byServiceLine.map((sl) => (
              <div key={sl.id}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 6,
                    fontSize: 13.5,
                  }}
                >
                  <div>
                    <span className="mono" style={{ color: 'var(--blue)', marginRight: 6 }}>
                      {sl.code}
                    </span>
                    <strong>{sl.label}</strong>
                  </div>
                  <span className="mono" style={{ color: 'var(--ink)', fontWeight: 600 }}>
                    {formatCurrency(sl.value)}{' '}
                    <span style={{ color: 'var(--muted)', fontWeight: 400 }}>
                      ({sl.count} opps · {sl.pilots} pilots · {sl.wins} won)
                    </span>
                  </span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${Math.max(4, sl.pct)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h3 className="card-title">Team Ownership &amp; Activity</h3>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Owner</th>
                  <th>Opps</th>
                  <th>Outreach</th>
                  <th>Replies</th>
                  <th>Pilots / Wins</th>
                  <th>Active Value</th>
                </tr>
              </thead>
              <tbody>
                {byOwner.map((row) => (
                  <tr key={row.member.id}>
                    <td>
                      <strong style={{ color: 'var(--ink)' }}>{row.member.full_name}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{row.member.role}</div>
                    </td>
                    <td className="mono">{row.oppsCount}</td>
                    <td className="mono">{row.outreachCount}</td>
                    <td className="mono">{row.replies}</td>
                    <td className="mono">
                      {row.pilots} / <span style={{ color: 'var(--ok)' }}>{row.wins}</span>
                    </td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {formatCurrency(row.activeVal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Breakdown by Source */}
      <section className="card">
        <div className="card-head">
          <h3 className="card-title">Performance by Lead Source</h3>
          {hygiene.unassignedCompanies.length > 0 && (
            <span className="pill pill-warn">
              <AlertTriangle size={12} /> {hygiene.unassignedCompanies.length} unassigned companies
            </span>
          )}
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Prospects</th>
                <th>Opportunities</th>
                <th>Proposals / Pilots</th>
                <th>Wins</th>
                <th>Pipeline + Won Value</th>
              </tr>
            </thead>
            <tbody>
              {bySource.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ color: 'var(--muted)', textAlign: 'center', padding: 20 }}>
                    No records match the selected filters.
                  </td>
                </tr>
              ) : (
                bySource.map((row) => (
                  <tr key={row.source}>
                    <td>
                      <strong>{row.source}</strong>
                    </td>
                    <td className="mono">{row.prospects}</td>
                    <td className="mono">{row.opps}</td>
                    <td className="mono">{row.pilots}</td>
                    <td className="mono" style={{ color: 'var(--ok)', fontWeight: 600 }}>
                      {row.wins}
                    </td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {formatCurrency(row.value)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
