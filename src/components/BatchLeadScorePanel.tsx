'use client';

import React, { useState } from 'react';
import { CheckCircle2, Gauge, RefreshCw, Sparkles, X } from 'lucide-react';
import { SERVICE_LINE_MAP } from '@/lib/constants';
import type { BatchLeadScoreItem, Company } from '@/lib/types';

interface BatchLeadScorePanelProps {
  results: BatchLeadScoreItem[];
  scoring: boolean;
  error: string;
  onOpenCompany: (companyId: string) => void;
  onBulkApply: (
    updates: Array<{
      id: string;
      patch: Pick<Company, 'priority' | 'fit_tier' | 'service_fit'>;
    }>
  ) => Promise<void>;
  onClose: () => void;
}

export default function BatchLeadScorePanel({
  results,
  scoring,
  error,
  onOpenCompany,
  onBulkApply,
  onClose,
}: BatchLeadScorePanelProps) {
  const [applying, setApplying] = useState(false);
  const [appliedIds, setAppliedIds] = useState<string[]>([]);

  const scoredResults = results.filter((r) => r.score !== null);
  const unapplied = scoredResults.filter((r) => !appliedIds.includes(r.company_id));

  async function handleApplyAll() {
    if (unapplied.length === 0) return;
    setApplying(true);
    try {
      await onBulkApply(
        unapplied.map((r) => ({
          id: r.company_id,
          patch: {
            priority: r.score!.recommended_priority,
            fit_tier: r.score!.recommended_fit_tier,
            service_fit: r.score!.recommended_service_fit,
          },
        }))
      );
      setAppliedIds((prev) => [...prev, ...unapplied.map((r) => r.company_id)]);
    } finally {
      setApplying(false);
    }
  }

  async function handleApplyOne(item: BatchLeadScoreItem) {
    if (!item.score) return;
    setApplying(true);
    try {
      await onBulkApply([
        {
          id: item.company_id,
          patch: {
            priority: item.score.recommended_priority,
            fit_tier: item.score.recommended_fit_tier,
            service_fit: item.score.recommended_service_fit,
          },
        },
      ]);
      setAppliedIds((prev) => (prev.includes(item.company_id) ? prev : [...prev, item.company_id]));
    } finally {
      setApplying(false);
    }
  }

  return (
    <section className="card card-pad decision-panel" style={{ marginBottom: 14 }}>
      <div className="decision-panel-head">
        <div>
          <span className="kicker">
            <Gauge size={12} /> AI TOOL · BATCH CALIBRATED LEAD SCORING (GEMINI-DECISION-1)
          </span>
          <h3 className="card-title" style={{ marginTop: 2 }}>
            Batch Triage Results — Sorted by Outreach Readiness (0–100)
          </h3>
        </div>
        <div className="decision-panel-actions">
          {scoredResults.length > 0 && (
            <button
              type="button"
              className="btn btn-ok btn-sm"
              disabled={applying || scoring || unapplied.length === 0}
              onClick={handleApplyAll}
            >
              <CheckCircle2 size={13} />{' '}
              {unapplied.length === 0
                ? 'All Applied'
                : applying
                  ? 'Applying…'
                  : `Bulk Apply P0/P1/P2 + Service Fit (${unapplied.length})`}
            </button>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      </div>

      {scoring && (
        <div className="banner" style={{ marginTop: 10 }}>
          <RefreshCw size={14} className="spin" />
          <span>
            Running parallel <span className="mono">gemini-decision-1</span> evaluations (0 output
            tokens)…
          </span>
        </div>
      )}

      {error && (
        <div className="banner banner-danger" style={{ marginTop: 10 }}>
          <span>{error}</span>
        </div>
      )}

      {results.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Readiness</th>
                <th>Company</th>
                <th>Priority</th>
                <th>ICP Fit</th>
                <th>Recommended Service Fit</th>
                <th>Outreach Now</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {results.map((item) => {
                const sc = item.score;
                const isApplied = appliedIds.includes(item.company_id);
                return (
                  <tr key={item.company_id}>
                    <td>
                      {sc ? (
                        <span
                          className={`pill mono ${
                            sc.outreach_readiness.normalized_score >= 65
                              ? 'pill-ok'
                              : sc.outreach_readiness.normalized_score >= 40
                                ? 'pill-blue'
                                : 'pill-warn'
                          }`}
                        >
                          {sc.outreach_readiness.normalized_score}/100
                        </span>
                      ) : (
                        <span className="pill pill-danger">Error</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => onOpenCompany(item.company_id)}
                        style={{
                          border: 0,
                          background: 'none',
                          padding: 0,
                          fontWeight: 700,
                          color: 'var(--ink)',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        {item.company_name}
                      </button>
                      {item.error && (
                        <div style={{ fontSize: 11.5, color: 'var(--danger)' }}>{item.error}</div>
                      )}
                    </td>
                    <td>
                      {sc && (
                        <span
                          className={`pill mono ${
                            sc.recommended_priority === 'P0'
                              ? 'pill-danger'
                              : sc.recommended_priority === 'P1'
                                ? 'pill-blue'
                                : ''
                          }`}
                        >
                          {sc.recommended_priority} ({Math.round(sc.priority.confidence * 100)}%)
                        </span>
                      )}
                    </td>
                    <td>
                      {sc && (
                        <span className="mono" style={{ fontSize: 12 }}>
                          {sc.recommended_fit_tier} ({Math.round(sc.fit_tier.confidence * 100)}%)
                        </span>
                      )}
                    </td>
                    <td>
                      {sc && (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {sc.recommended_service_fit.map((sl) => (
                            <span key={sl} className="pill" style={{ fontSize: 11 }}>
                              <span className="mono">{SERVICE_LINE_MAP[sl].code}</span>{' '}
                              {SERVICE_LINE_MAP[sl].shortLabel}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {sc ? `${Math.round(sc.worth_immediate_outreach.probability * 100)}%` : '—'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {sc && (
                        <button
                          type="button"
                          className={`btn btn-sm ${isApplied ? 'btn-ghost' : 'btn-secondary'}`}
                          disabled={applying || isApplied}
                          onClick={() => handleApplyOne(item)}
                        >
                          {isApplied ? (
                            <>
                              <CheckCircle2 size={12} /> Applied
                            </>
                          ) : (
                            <>
                              <Sparkles size={12} /> Apply
                            </>
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
