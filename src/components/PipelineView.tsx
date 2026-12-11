'use client';

import React, { useMemo, useState, useSyncExternalStore } from 'react';
import {
  CheckCircle2,
  Handshake,
  LayoutGrid,
  List,
  Plus,
  Search,
  Send,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import MobilePipeline from './MobilePipeline';
import SourceEvidenceBox from './SourceEvidenceBox';
import {
  ACTIVE_STAGES,
  addDaysIsoDate,
  daysBetween,
  formatCurrency,
  formatShortDate,
  isOverdue,
  isPaused,
  LEAD_SOURCES,
  PIPELINE_STAGES,
  ROLE_LABELS,
  SERVICE_LINE_MAP,
  SERVICE_LINES,
  STAGE_LABEL_MAP,
} from '@/lib/constants';
import { findMatchingPartnerForCompany } from '@/lib/workflow';
import type {
  Company,
  CompanyIntelProfile,
  Opportunity,
  OpportunityStage,
  PartnerRecord,
  ServiceLine,
  TeamMember,
} from '@/lib/types';

interface PipelineViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  companies: Company[];
  opportunities: Opportunity[];
  partners: PartnerRecord[];
  companyIntel?: Record<string, CompanyIntelProfile>;
  staleStageDays: number;
  onOpenCompany: (companyId: string) => void;
  onGoToCompanies: () => void;
  onOpenComposer: (companyId: string, opportunityId?: string) => void;
  onConvertToPartner?: (company: Company, opportunityId?: string | null) => Promise<void>;
  onCreateOpportunity: (payload: Partial<Opportunity>) => Promise<void>;
  onUpdateOpportunity: (id: string, patch: Partial<Opportunity>) => Promise<void>;
  onBatchAssignOpportunities: (ids: string[], ownerId: string | null) => Promise<void>;
  onBatchDeleteOpportunities: (ids: string[]) => Promise<void>;
}

const COMPACT_PIPELINE_QUERY = '(max-width: 680px)';

function subscribeToCompactLayout(onChange: () => void) {
  const query = window.matchMedia(COMPACT_PIPELINE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export default function PipelineView({
  currentUser,
  team,
  companies,
  opportunities,
  partners,
  companyIntel,
  staleStageDays,
  onOpenCompany,
  onGoToCompanies,
  onOpenComposer,
  onConvertToPartner,
  onCreateOpportunity,
  onUpdateOpportunity,
  onBatchAssignOpportunities,
  onBatchDeleteOpportunities,
}: PipelineViewProps) {
  const compactLayout = useSyncExternalStore(
    subscribeToCompactLayout,
    () => window.matchMedia(COMPACT_PIPELINE_QUERY).matches,
    () => false
  );
  const [showFullPipeline, setShowFullPipeline] = useState(false);
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [search, setSearch] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [showNewModal, setShowNewModal] = useState(false);
  const [showGuide, setShowGuide] = useState(true);

  // Batch selection & assignment
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchOwnerId, setBatchOwnerId] = useState<string>(currentUser.id);
  const [batchBusy, setBatchBusy] = useState(false);

  // New Opportunity form
  const [companyId, setCompanyId] = useState(companies[0]?.id || '');
  const [title, setTitle] = useState('');
  const [ownerId, setOwnerId] = useState(currentUser.id);
  const [stage, setStage] = useState<OpportunityStage>('new');
  const [serviceLine, setServiceLine] = useState<ServiceLine>('annotation_data');
  const [estimatedValue, setEstimatedValue] = useState('25000');
  const [source, setSource] = useState<string>('Vendor Call / RFP');
  const [nextAction, setNextAction] = useState('Qualify buying signal & draft tailored pitch');
  const [nextActionDate, setNextActionDate] = useState(addDaysIsoDate(2));
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const activeTeam = useMemo(() => team.filter((m) => m.active), [team]);
  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return opportunities.filter((o) => {
      if (ownerFilter !== 'all' && o.owner_id !== ownerFilter) return false;
      if (serviceFilter !== 'all' && o.service_line !== serviceFilter) return false;
      if (q) {
        const comp = companyMap.get(o.company_id);
        const companyName = comp?.name.toLowerCase() || '';
        const text = `${o.title} ${companyName} ${o.next_action} ${o.source} ${comp?.source_url || ''} ${comp?.source_post_title || ''} ${comp?.source_post_excerpt || ''}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [opportunities, ownerFilter, serviceFilter, search, companyMap]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((o) => selectedSet.has(o.id));

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (allFilteredSelected) setSelectedIds([]);
    else setSelectedIds(filtered.map((o) => o.id));
  }

  async function handleBatchAssign() {
    if (selectedIds.length === 0) return;
    setBatchBusy(true);
    try {
      await onBatchAssignOpportunities(selectedIds, batchOwnerId || null);
      setSelectedIds([]);
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleBatchDelete() {
    if (selectedIds.length === 0) return;
    if (
      !window.confirm(
        `Delete ${selectedIds.length} selected pipeline opportunit${selectedIds.length === 1 ? 'y' : 'ies'}? This cannot be undone.`
      )
    ) {
      return;
    }
    setBatchBusy(true);
    try {
      await onBatchDeleteOpportunities(selectedIds);
      setSelectedIds([]);
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!companyId || !title.trim()) {
      setFormErr('Please pick a company and enter an opportunity title.');
      return;
    }
    if (ACTIVE_STAGES.includes(stage) && (!nextAction.trim() || !nextActionDate)) {
      setFormErr('Active opportunities require a next action and a dated follow-up.');
      return;
    }
    setSaving(true);
    try {
      await onCreateOpportunity({
        company_id: companyId,
        title: title.trim(),
        owner_id: canAssign ? ownerId : currentUser.id,
        stage,
        service_line: serviceLine,
        estimated_value: Number(estimatedValue || 0),
        source,
        next_action: nextAction.trim(),
        next_action_date: nextActionDate || null,
        notes: notes.trim(),
      });
      setShowNewModal(false);
      setTitle('');
      setNotes('');
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Could not create opportunity.');
    } finally {
      setSaving(false);
    }
  }

  if (compactLayout && !showFullPipeline) {
    return (
      <MobilePipeline
        companies={companies}
        team={team}
        opportunities={opportunities}
        currentUser={currentUser}
        onOpenCompany={onOpenCompany}
        onUpdateOpportunity={onUpdateOpportunity}
        onShowFullPipeline={() => setShowFullPipeline(true)}
      />
    );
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
            <span className="kicker-muted">03 /</span> OPPORTUNITY PIPELINE
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            From signal to <span className="serif">signed pilot.</span>
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowGuide((v) => !v)}
          >
            {showGuide ? 'Hide Guide' : 'Pipeline Guide'}
          </button>
          {compactLayout && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowFullPipeline(false)}>
              Compact view
            </button>
          )}
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${viewMode === 'board' ? 'active' : ''}`}
              onClick={() => setViewMode('board')}
            >
              <LayoutGrid size={13} style={{ display: 'inline', marginRight: 5 }} /> Board
            </button>
            <button
              type="button"
              className={`tab-btn ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
            >
              <List size={13} style={{ display: 'inline', marginRight: 5 }} /> Table
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setCompanyId(companies[0]?.id || '');
              setFormErr('');
              setShowNewModal(true);
            }}
          >
            <Plus size={15} /> New Opportunity
          </button>
        </div>
      </div>

      {/* Collapsible Guidance Prompt for Adding Companies, People & Deals */}
      {showGuide && (
        <div
          className="banner"
          style={{
            marginBottom: 16,
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ flex: 1, minWidth: 260, fontSize: 13 }}>
            <strong style={{ color: 'var(--ink)', display: 'block', marginBottom: 4 }}>
              How to add companies, people &amp; deals to the pipeline
            </strong>
            <div>
              <strong>1. Company &amp; People first:</strong> Add new companies + decision-makers
              (Founders, CTO, Head of Data) in <strong>Companies</strong> via manual form,{' '}
              <strong>Batch Import CSV</strong>, or <strong>Scrape Web / IG / FB</strong>. Click any
              company name on a card to add more contacts.
            </div>
            <div style={{ marginTop: 3 }}>
              <strong>2. Open Opportunities:</strong> Click <strong>New Opportunity</strong> for
              each project (one company can hold multiple deals). Always set an{' '}
              <strong>Owner</strong> and a <strong>dated Next Action</strong> so it automatically
              surfaces in <strong>My Work</strong>.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onGoToCompanies}
            >
              + Add Company &amp; People →
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowGuide(false)}
              title="Dismiss guide"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap">
          <Search size={14} />
          <input
            className="input"
            placeholder="Search opportunities, companies, next steps…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="select"
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
        >
          <option value="all">All owners</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.full_name} ({ROLE_LABELS[m.role]})
            </option>
          ))}
        </select>

        <select
          className="select"
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
        >
          <option value="all">All service lines</option>
          {SERVICE_LINES.map((sl) => (
            <option key={sl.id} value={sl.id}>
              {sl.label}
            </option>
          ))}
        </select>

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

      {/* Always-Visible Bulk Pipeline Action Bar (Admins & Managers) */}
      {canAssign && filtered.length > 0 && (
        <div
          className="banner"
          style={{
            marginBottom: 14,
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            background: selectedIds.length > 0 ? 'var(--blue-soft)' : 'var(--paper)',
            borderColor:
              selectedIds.length > 0 ? 'rgba(21, 72, 237, 0.25)' : 'var(--line)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {selectedIds.length > 0 ? (
              <>
                <span className="pill pill-ink mono">{selectedIds.length} selected</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedIds([])}
                >
                  <X size={13} /> Clear
                </button>
              </>
            ) : (
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                Select opportunities below to batch assign or delete.
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>
              Assign to:
            </span>
            <select
              className="select"
              style={{ width: 220, padding: '6px 9px', fontSize: 12.5 }}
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
              disabled={batchBusy || selectedIds.length === 0}
              onClick={handleBatchAssign}
            >
              <UserCheck size={13} /> {batchBusy ? 'Saving…' : 'Assign Selected'}
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={batchBusy || selectedIds.length === 0}
              onClick={handleBatchDelete}
            >
              <Trash2 size={13} />{' '}
              {selectedIds.length > 0
                ? `Delete Selected (${selectedIds.length})`
                : 'Batch Delete'}
            </button>
          </div>
        </div>
      )}

      {viewMode === 'board' ? (
        <div className="kanban-board">
          {PIPELINE_STAGES.map((col) => {
            const items = filtered.filter((o) => o.stage === col.id);
            const totalVal = items.reduce((s, o) => s + o.estimated_value, 0);

            return (
              <div key={col.id} className="kanban-col">
                <div className="kanban-col-head">
                  <div className="kanban-col-title">
                    <span>{col.label}</span>
                    <span className="pill" style={{ padding: '1px 7px', fontSize: 11 }}>
                      {items.length}
                    </span>
                  </div>
                  <span className="kanban-col-val">{formatCurrency(totalVal)}</span>
                </div>

                {items.length === 0 ? (
                  <div
                    style={{
                      padding: 16,
                      textAlign: 'center',
                      fontSize: 12,
                      color: 'var(--muted-2)',
                      border: '1px dashed var(--line-2)',
                      borderRadius: 10,
                    }}
                  >
                    No opportunities
                  </div>
                ) : (
                  items.map((opp) => {
                    const company = companyMap.get(opp.company_id);
                    const owner = opp.owner_id ? teamMap.get(opp.owner_id) : null;
                    const overdueFlag = !col.isClosed && isOverdue(opp.next_action_date, opp.paused_until);
                    const missingFlag =
                      !col.isClosed && !isPaused(opp.paused_until) && (!opp.next_action?.trim() || !opp.next_action_date);
                    const staleDays = daysBetween(opp.stage_entered_at);
                    const canEdit = canAssign || opp.owner_id === currentUser.id;
                    const isSelected = selectedSet.has(opp.id);

                    return (
                      <article
                        key={opp.id}
                        className="opp-card"
                        style={
                          isSelected
                            ? { borderColor: 'var(--blue)', background: 'var(--blue-soft)' }
                            : undefined
                        }
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            {canAssign && (
                              <input
                                type="checkbox"
                                aria-label={`Select opportunity ${opp.title}`}
                                checked={isSelected}
                                onChange={() => toggleSelect(opp.id)}
                                style={{ flexShrink: 0 }}
                              />
                            )}
                            <button
                              type="button"
                              className="opp-card-company"
                              style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                              onClick={() => onOpenCompany(opp.company_id)}
                            >
                              {company?.name || 'Company'}
                            </button>
                          </div>
                          <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>
                            {formatCurrency(opp.estimated_value)}
                          </span>
                        </div>

                        <h4
                          className="opp-card-title"
                          style={{ cursor: 'pointer' }}
                          onClick={() => onOpenCompany(opp.company_id)}
                        >
                          {opp.title}
                        </h4>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                          <span className="pill pill-blue" style={{ fontSize: 10.5 }}>
                            {SERVICE_LINE_MAP[opp.service_line]?.shortLabel}
                          </span>
                          {!col.isClosed && isPaused(opp.paused_until) && (
                            <span className="pill" style={{ fontSize: 10.5 }}>
                              Paused → {formatShortDate(opp.paused_until)}
                            </span>
                          )}
                          {!col.isClosed && staleDays >= staleStageDays && (
                            <span className="pill pill-warn" style={{ fontSize: 10.5 }}>
                              {staleDays}d in stage
                            </span>
                          )}
                        </div>

                        {(company?.source_url ||
                          company?.source_post_excerpt ||
                          company?.source_posted_at ||
                          company?.website) && (
                          <SourceEvidenceBox
                            sourceUrl={company?.source_url || company?.website}
                            postTitle={company?.source_post_title}
                            postExcerpt={company?.source_post_excerpt || company?.buying_signal}
                            postedAt={company?.source_posted_at}
                            dateFound={company?.date_found}
                            compact
                          />
                        )}

                        {opp.stage === 'new' && canEdit && (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ flex: 1, padding: '5px 8px', minHeight: 28, fontSize: 11.5 }}
                              onClick={() => onUpdateOpportunity(opp.id, { stage: 'qualified' })}
                            >
                              <CheckCircle2 size={12} /> Approve → Qualified
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '5px 8px', minHeight: 28, fontSize: 11.5 }}
                              onClick={() => onOpenCompany(opp.company_id)}
                            >
                              Review
                            </button>
                          </div>
                        )}

                        {!col.isClosed && (
                          <div
                            className={`opp-next-box ${
                              overdueFlag ? 'overdue' : missingFlag ? 'missing' : ''
                            }`}
                          >
                            {missingFlag ? (
                              <strong>Missing next action / date</strong>
                            ) : (
                              <>
                                <div style={{ fontWeight: 600 }}>{opp.next_action}</div>
                                <div className="mono" style={{ fontSize: 11, opacity: 0.85, marginTop: 2 }}>
                                  {overdueFlag ? 'Overdue · ' : 'Due '}
                                  {formatShortDate(opp.next_action_date)}
                                </div>
                              </>
                            )}
                          </div>
                        )}

                        <div className="opp-card-meta" style={{ flexWrap: 'wrap', gap: 6 }}>
                          {canAssign ? (
                            <select
                              aria-label="Assign opportunity owner"
                              className="select"
                              style={{ padding: '3px 6px', fontSize: 11, width: 'auto', maxWidth: 145 }}
                              value={opp.owner_id || ''}
                              onChange={(e) =>
                                onUpdateOpportunity(opp.id, { owner_id: e.target.value || null })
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
                            <span>
                              {owner ? `${owner.full_name}` : 'Unassigned'}
                            </span>
                          )}
                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                            {company && onConvertToPartner && (
                              findMatchingPartnerForCompany(company, partners) ? (
                                <span className="pill pill-ok" style={{ fontSize: 10.5 }}>
                                  Partner ✓
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-ok btn-sm"
                                  style={{ padding: '4px 7px', minHeight: 26, fontSize: 11 }}
                                  title={`Promote ${company.name} to Active Partner`}
                                  onClick={() => onConvertToPartner(company, opp.id)}
                                >
                                  <Handshake size={11} /> Partner
                                </button>
                              )
                            )}
                            {companyIntel?.[opp.company_id]?.outreach_draft ? (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                style={{ padding: '4px 8px', minHeight: 26, fontSize: 11 }}
                                title={`Resume autosaved draft: "${companyIntel[opp.company_id].outreach_draft!.subject || 'Untitled draft'}" (not yet logged as sent)`}
                                onClick={() => onOpenComposer(opp.company_id, opp.id)}
                              >
                                <Send size={11} /> Resume Draft
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '4px 8px', minHeight: 26 }}
                                title="Draft outreach with Gemini"
                                onClick={() => onOpenComposer(opp.company_id, opp.id)}
                              >
                                <Send size={12} />
                              </button>
                            )}
                            {canEdit && (
                              <select
                                aria-label="Move opportunity stage"
                                className="select"
                                style={{ padding: '3px 7px', fontSize: 11.5, width: 'auto', minWidth: 96 }}
                                value={opp.stage}
                                onChange={(e) =>
                                  onUpdateOpportunity(opp.id, {
                                    stage: e.target.value as OpportunityStage,
                                  })
                                }
                              >
                                {PIPELINE_STAGES.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.shortLabel}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <section className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  {canAssign && (
                    <th style={{ width: 38 }}>
                      <input
                        type="checkbox"
                        aria-label="Select all opportunities"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAll}
                      />
                    </th>
                  )}
                  <th>Company &amp; Opportunity</th>
                  <th>Source Post &amp; Posted Date</th>
                  <th>Service Line</th>
                  <th>Stage</th>
                  <th>Owner</th>
                  <th>Est. Value</th>
                  <th>Next Action &amp; Due Date</th>
                  <th>Days in Stage</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((opp) => {
                  const company = companyMap.get(opp.company_id);
                  const canEdit = canAssign || opp.owner_id === currentUser.id;
                  const days = daysBetween(opp.stage_entered_at);
                  const overdueFlag =
                    ACTIVE_STAGES.includes(opp.stage) &&
                    isOverdue(opp.next_action_date, opp.paused_until);
                  const isSelected = selectedSet.has(opp.id);

                  return (
                    <tr
                      key={opp.id}
                      style={isSelected ? { background: 'var(--blue-soft)' } : undefined}
                    >
                      {canAssign && (
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Select opportunity ${opp.title}`}
                            checked={isSelected}
                            onChange={() => toggleSelect(opp.id)}
                          />
                        </td>
                      )}
                      <td>
                        <button
                          type="button"
                          onClick={() => onOpenCompany(opp.company_id)}
                          style={{
                            border: 0,
                            background: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <div className="mono" style={{ fontSize: 11, color: 'var(--blue)' }}>
                            {company?.name}
                          </div>
                          <strong style={{ color: 'var(--ink)' }}>{opp.title}</strong>
                        </button>
                        {companyIntel?.[opp.company_id]?.outreach_draft && (
                          <div style={{ marginTop: 4 }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ padding: '2px 8px', minHeight: 22, fontSize: 11 }}
                              title={`Resume autosaved draft: "${companyIntel[opp.company_id].outreach_draft!.subject || 'Untitled draft'}"`}
                              onClick={() => onOpenComposer(opp.company_id, opp.id)}
                            >
                              <Send size={10} /> Draft saved · Resume
                            </button>
                          </div>
                        )}
                      </td>
                      <td style={{ minWidth: 250, maxWidth: 320 }}>
                        {company &&
                        (company.source_url ||
                          company.source_post_excerpt ||
                          company.source_posted_at ||
                          company.website) ? (
                          <SourceEvidenceBox
                            sourceUrl={company.source_url || company.website}
                            postTitle={company.source_post_title}
                            postExcerpt={company.source_post_excerpt || company.buying_signal}
                            postedAt={company.source_posted_at}
                            dateFound={company.date_found}
                            compact
                          />
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>No source post linked</span>
                        )}
                      </td>
                      <td>
                        <span className="pill pill-blue">
                          {SERVICE_LINE_MAP[opp.service_line]?.shortLabel}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          {canEdit ? (
                            <select
                              className="select"
                              style={{ padding: '5px 8px', fontSize: 12.5, width: 150 }}
                              value={opp.stage}
                              onChange={(e) =>
                                onUpdateOpportunity(opp.id, {
                                  stage: e.target.value as OpportunityStage,
                                })
                              }
                            >
                              {PIPELINE_STAGES.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="pill">{STAGE_LABEL_MAP[opp.stage]}</span>
                          )}
                          {opp.stage === 'new' && canEdit && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ padding: '3px 8px', minHeight: 25, fontSize: 11, width: 150 }}
                              onClick={() => onUpdateOpportunity(opp.id, { stage: 'qualified' })}
                            >
                              <CheckCircle2 size={11} /> Approve → Qualified
                            </button>
                          )}
                        </div>
                      </td>
                      <td>
                        {canAssign ? (
                          <select
                            className="select"
                            style={{ padding: '5px 8px', fontSize: 12.5, width: 195 }}
                            value={opp.owner_id || ''}
                            onChange={(e) =>
                              onUpdateOpportunity(opp.id, { owner_id: e.target.value || null })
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
                          teamMap.get(opp.owner_id || '')?.full_name || 'Unassigned'
                        )}
                      </td>
                      <td className="mono" style={{ fontWeight: 700 }}>
                        {formatCurrency(opp.estimated_value)}
                      </td>
                      <td>
                        {opp.next_action ? (
                          <div>
                            <div style={{ fontSize: 13 }}>{opp.next_action}</div>
                            <span
                              className={`mono ${overdueFlag ? 'pill pill-danger' : ''}`}
                              style={{ fontSize: 11.5, color: overdueFlag ? undefined : 'var(--muted)' }}
                            >
                              {formatShortDate(opp.next_action_date)}
                            </span>
                          </div>
                        ) : (
                          <span className="pill pill-warn">Missing next step</span>
                        )}
                      </td>
                      <td className="mono">
                        <span
                          className={
                            ACTIVE_STAGES.includes(opp.stage) && days >= staleStageDays
                              ? 'pill pill-warn'
                              : ''
                          }
                        >
                          {days}d
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* New Opportunity Modal */}
      {showNewModal && (
        <div className="overlay">
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">NEW OPPORTUNITY</p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  Add project to pipeline
                </h3>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowNewModal(false)}>
                <X size={17} />
              </button>
            </div>
            <form onSubmit={handleCreate}>
              <div className="modal-body">
                {formErr && <div className="banner banner-danger">{formErr}</div>}

                <div className="form-grid">
                  <div className="field col-span-2">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <label>Company *</label>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                        onClick={() => {
                          setShowNewModal(false);
                          onGoToCompanies();
                        }}
                      >
                        + Company not listed? Add company &amp; contacts →
                      </button>
                    </div>
                    <select
                      className="select"
                      required
                      value={companyId}
                      onChange={(e) => setCompanyId(e.target.value)}
                    >
                      <option value="">Select company…</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.domain || 'no domain'})
                        </option>
                      ))}
                    </select>
                    <span className="hint">
                      Tip: Name the specific project or pilot (e.g., &ldquo;48-hr 500-clip Video QA
                      Pilot&rdquo;) and set a dated next action so it lands in your daily My Work
                      queue.
                    </span>
                  </div>

                  <div className="field col-span-2">
                    <label>Opportunity title *</label>
                    <input
                      className="input"
                      required
                      placeholder="e.g. Tagalog Speech 50-Sample Calibration Pilot"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>ACES Service Line</label>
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

                  <div className="field">
                    <label>Stage</label>
                    <select
                      className="select"
                      value={stage}
                      onChange={(e) => setStage(e.target.value as OpportunityStage)}
                    >
                      {PIPELINE_STAGES.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label>Owner *</label>
                    <select
                      className="select"
                      disabled={!canAssign}
                      value={ownerId}
                      onChange={(e) => setOwnerId(e.target.value)}
                    >
                      {activeTeam.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.full_name} ({ROLE_LABELS[m.role]})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label>Estimated Value (USD)</label>
                    <input
                      type="number"
                      min={0}
                      step={500}
                      className="input"
                      value={estimatedValue}
                      onChange={(e) => setEstimatedValue(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Next Action *</label>
                    <input
                      className="input"
                      required={ACTIVE_STAGES.includes(stage)}
                      placeholder="Concrete next step…"
                      value={nextAction}
                      onChange={(e) => setNextAction(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Next Action Date *</label>
                    <input
                      type="date"
                      className="input"
                      required={ACTIVE_STAGES.includes(stage)}
                      value={nextActionDate}
                      onChange={(e) => setNextActionDate(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Source</label>
                    <select
                      className="select"
                      value={source}
                      onChange={(e) => setSource(e.target.value)}
                    >
                      {LEAD_SOURCES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field col-span-2">
                    <label>Notes</label>
                    <textarea
                      className="textarea"
                      placeholder="Scope details, timeline, stakeholders…"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              <div className="modal-foot">
                <button type="button" className="btn btn-ghost" onClick={() => setShowNewModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Creating…' : 'Create Opportunity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
