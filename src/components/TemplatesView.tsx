'use client';

import React, { useMemo, useState } from 'react';
import { FileText, Plus, Save, Trash2 } from 'lucide-react';
import {
  CHANNEL_LABEL_MAP,
  formatCurrency,
  SERVICE_LINE_MAP,
  SERVICE_LINES,
} from '@/lib/constants';
import type {
  Company,
  Opportunity,
  OutreachLog,
  OutreachTemplate,
  TemplateServiceLine,
} from '@/lib/types';

interface TemplatesViewProps {
  templates: OutreachTemplate[];
  outreachLogs: OutreachLog[];
  opportunities: Opportunity[];
  companies: Company[];
  onCreateTemplate: (payload: Partial<OutreachTemplate>) => Promise<void>;
  onUpdateTemplate: (id: string, patch: Partial<OutreachTemplate>) => Promise<void>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export default function TemplatesView({
  templates,
  outreachLogs,
  opportunities,
  companies,
  onCreateTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onToast,
}: TemplatesViewProps) {
  const [selectedId, setSelectedId] = useState<string>(templates[0]?.id || 'new');
  const selected = templates.find((t) => t.id === selectedId) || null;

  const [name, setName] = useState(selected?.name || '');
  const [serviceLine, setServiceLine] = useState<TemplateServiceLine>(
    selected?.service_line || 'annotation_data'
  );
  const [channel, setChannel] = useState<OutreachTemplate['channel']>(
    selected?.channel || 'email'
  );
  const [subjectTemplate, setSubjectTemplate] = useState(selected?.subject_template || '');
  const [bodyTemplate, setBodyTemplate] = useState(selected?.body_template || '');
  const [saving, setSaving] = useState(false);

  function selectTemplate(tpl: OutreachTemplate | null) {
    if (!tpl) {
      setSelectedId('new');
      setName('');
      setServiceLine('annotation_data');
      setChannel('email');
      setSubjectTemplate('');
      setBodyTemplate('');
      return;
    }
    setSelectedId(tpl.id);
    setName(tpl.name);
    setServiceLine(tpl.service_line);
    setChannel(tpl.channel);
    setSubjectTemplate(tpl.subject_template);
    setBodyTemplate(tpl.body_template);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !bodyTemplate.trim()) return;
    setSaving(true);
    try {
      if (selected) {
        await onUpdateTemplate(selected.id, {
          name: name.trim(),
          service_line: serviceLine,
          channel,
          subject_template: subjectTemplate.trim(),
          body_template: bodyTemplate.trim(),
        });
        onToast('Updated outreach template.');
      } else {
        await onCreateTemplate({
          name: name.trim(),
          service_line: serviceLine,
          channel,
          subject_template: subjectTemplate.trim(),
          body_template: bodyTemplate.trim(),
        });
        onToast('Created new outreach template.');
      }
    } finally {
      setSaving(false);
    }
  }

  // Performance reporting per template
  const templateMetrics = useMemo(() => {
    return templates.map((t) => {
      const logs = outreachLogs.filter((l) => l.template_id === t.id);
      const replies = logs.filter((l) => l.replied).length;
      const replyRate = logs.length > 0 ? Math.round((replies / logs.length) * 100) : 0;
      const opps = opportunities.filter((o) => o.template_id === t.id);
      const pilots = opps.filter((o) => o.stage === 'proposal_pilot').length;
      const wins = opps.filter((o) => o.stage === 'won');
      const wonValue = wins.reduce((s, o) => s + o.estimated_value, 0);
      return { template: t, sends: logs.length, replies, replyRate, pilots, wins: wins.length, wonValue };
    });
  }, [templates, outreachLogs, opportunities]);

  // Conversion reporting per lead source
  const sourceMetrics = useMemo(() => {
    const companySourceMap = new Map(companies.map((c) => [c.id, c.source]));
    const sources = new Set<string>([
      ...companies.map((c) => c.source),
      ...opportunities.map((o) => o.source),
    ]);
    return Array.from(sources)
      .map((src) => {
        const srcLogs = outreachLogs.filter((l) => companySourceMap.get(l.company_id) === src);
        const replies = srcLogs.filter((l) => l.replied).length;
        const replyRate = srcLogs.length > 0 ? Math.round((replies / srcLogs.length) * 100) : 0;
        const srcOpps = opportunities.filter((o) => o.source === src);
        const pilots = srcOpps.filter((o) => o.stage === 'proposal_pilot').length;
        const wins = srcOpps.filter((o) => o.stage === 'won');
        return {
          source: src,
          sends: srcLogs.length,
          replies,
          replyRate,
          pilots,
          wins: wins.length,
          wonValue: wins.reduce((s, o) => s + o.estimated_value, 0),
        };
      })
      .sort((a, b) => b.wonValue - a.wonValue || b.replyRate - a.replyRate);
  }, [companies, outreachLogs, opportunities]);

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
            <span className="kicker-muted">07 /</span> OUTREACH TEMPLATES &amp; REPORTING
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Editable pitches &amp; <span className="serif">what converts.</span>
          </h2>
        </div>

        <button type="button" className="btn btn-primary" onClick={() => selectTemplate(null)}>
          <Plus size={15} /> New Template
        </button>
      </div>

      {/* Editor + Template Library */}
      <div className="split-wide" style={{ marginBottom: 20 }}>
        <section className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 className="card-title">
              {selected ? `Editing: ${selected.name}` : 'Create New Pitch Template'}
            </h3>
            {selected && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={async () => {
                  await onDeleteTemplate(selected.id);
                  selectTemplate(null);
                  onToast('Deleted template.');
                }}
              >
                <Trash2 size={13} /> Delete
              </button>
            )}
          </div>

          <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="form-grid-3">
              <div className="field">
                <label>Template Name *</label>
                <input
                  className="input"
                  required
                  placeholder="e.g. Tagalog Speech Pilot Intro"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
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
                <label>Channel</label>
                <select
                  className="select"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as OutreachTemplate['channel'])}
                >
                  <option value="email">Email</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="call">Call</option>
                  <option value="vendor_application">Vendor Application</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>Subject / Pitch Title Template</label>
              <input
                className="input"
                placeholder="e.g. 50-sample pilot for {{company_name}}"
                value={subjectTemplate}
                onChange={(e) => setSubjectTemplate(e.target.value)}
              />
            </div>

            <div className="field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <label>Body Template *</label>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {['{{company_name}}', '{{contact_name}}', '{{buying_signal}}', '{{sender_name}}'].map(
                    (token) => (
                      <button
                        key={token}
                        type="button"
                        className="pill mono"
                        style={{ cursor: 'pointer', fontSize: 10.5 }}
                        onClick={() => setBodyTemplate((prev) => `${prev}${prev ? ' ' : ''}${token}`)}
                      >
                        + {token}
                      </button>
                    )
                  )}
                </div>
              </div>
              <textarea
                className="textarea"
                style={{ minHeight: 165 }}
                required
                value={bodyTemplate}
                onChange={(e) => setBodyTemplate(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                <Save size={14} /> {saving ? 'Saving…' : selected ? 'Save Changes' : 'Create Template'}
              </button>
            </div>
          </form>
        </section>

        <section className="card">
          <div className="card-head">
            <h3 className="card-title">Template Library ({templates.length})</h3>
          </div>
          <div>
            {templates.map((t) => (
              <div
                key={t.id}
                onClick={() => selectTemplate(t)}
                style={{
                  padding: '13px 16px',
                  borderBottom: '1px solid var(--line)',
                  cursor: 'pointer',
                  background: selectedId === t.id ? 'var(--blue-tint)' : undefined,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 4 }}>
                  <FileText size={14} style={{ color: 'var(--blue)' }} />
                  <strong style={{ color: 'var(--ink)', fontSize: 13.5 }}>{t.name}</strong>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="pill pill-blue" style={{ fontSize: 10.5 }}>
                    {SERVICE_LINE_MAP[t.service_line]?.shortLabel}
                  </span>
                  <span className="pill" style={{ fontSize: 10.5 }}>
                    {CHANNEL_LABEL_MAP[t.channel]}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Performance Reporting */}
      <div className="split-2">
        <section className="card">
          <div className="card-head">
            <h3 className="card-title">Pitch Template Conversion Report</h3>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Template</th>
                  <th>Sends</th>
                  <th>Replies</th>
                  <th>Pilots</th>
                  <th>Won</th>
                </tr>
              </thead>
              <tbody>
                {templateMetrics.map((m) => (
                  <tr key={m.template.id}>
                    <td>
                      <strong style={{ color: 'var(--ink)' }}>{m.template.name}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                        {CHANNEL_LABEL_MAP[m.template.channel]} ·{' '}
                        {SERVICE_LINE_MAP[m.template.service_line]?.shortLabel}
                      </div>
                    </td>
                    <td className="mono">{m.sends}</td>
                    <td className="mono">
                      {m.replies}{' '}
                      <span style={{ color: 'var(--blue)' }}>({m.replyRate}%)</span>
                    </td>
                    <td className="mono">{m.pilots}</td>
                    <td className="mono" style={{ color: 'var(--ok)', fontWeight: 700 }}>
                      {m.wins} ({formatCurrency(m.wonValue)})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h3 className="card-title">Source-to-Reply &amp; Win Report</h3>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Lead Source</th>
                  <th>Outreach</th>
                  <th>Reply Rate</th>
                  <th>Pilots</th>
                  <th>Won Value</th>
                </tr>
              </thead>
              <tbody>
                {sourceMetrics.map((s) => (
                  <tr key={s.source}>
                    <td>
                      <strong style={{ color: 'var(--ink)' }}>{s.source}</strong>
                    </td>
                    <td className="mono">{s.sends}</td>
                    <td className="mono">
                      {s.replies} <span style={{ color: 'var(--blue)' }}>({s.replyRate}%)</span>
                    </td>
                    <td className="mono">{s.pilots}</td>
                    <td className="mono" style={{ color: 'var(--ok)', fontWeight: 700 }}>
                      {formatCurrency(s.wonValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
