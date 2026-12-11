'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { ACTIVE_STAGES, formatShortDate, PIPELINE_STAGES, STAGE_LABEL_MAP } from '@/lib/constants';
import type { Company, Opportunity, OpportunityStage, TeamMember } from '@/lib/types';

interface MobilePipelineProps {
  companies: Company[];
  team: TeamMember[];
  opportunities: Opportunity[];
  currentUser: TeamMember;
  onOpenCompany: (companyId: string) => void;
  onUpdateOpportunity: (id: string, patch: Partial<Opportunity>) => Promise<void>;
  onShowFullPipeline: () => void;
}

export default function MobilePipeline({
  companies,
  team,
  opportunities,
  currentUser,
  onOpenCompany,
  onUpdateOpportunity,
  onShowFullPipeline,
}: MobilePipelineProps) {
  const [search, setSearch] = useState('');
  const [owner, setOwner] = useState('all');
  const [stage, setStage] = useState('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const companyNames = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);
  const ownerNames = useMemo(() => new Map(team.map((member) => [member.id, member.full_name])), [team]);
  const query = search.trim().toLowerCase();
  const matches = opportunities.filter((opportunity) => {
    if (owner !== 'all' && (opportunity.owner_id || '') !== owner) return false;
    if (stage !== 'all' && opportunity.stage !== stage) return false;
    const name = companyNames.get(opportunity.company_id) || '';
    return `${name} ${opportunity.title}`.toLowerCase().includes(query);
  });
  const editing = opportunities.find((opportunity) => opportunity.id === editingId);

  return (
    <section className="mobile-pipeline" aria-label="Compact opportunity pipeline">
      <div className="mobile-pipeline-filters">
        <label className="mobile-pipeline-search">
          <span>Search opportunities</span>
          <input className="input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label>
          <span>Owner</span>
          <select className="select" value={owner} onChange={(event) => setOwner(event.target.value)}>
            <option value="all">All owners</option>
            <option value="">Unassigned</option>
            {team.map((member) => <option key={member.id} value={member.id}>{member.full_name}</option>)}
          </select>
        </label>
        <label>
          <span>Stage</span>
          <select className="select" value={stage} onChange={(event) => setStage(event.target.value)}>
            <option value="all">All stages</option>
            {PIPELINE_STAGES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <div className="mobile-pipeline-heading">
        <span>{matches.length} {matches.length === 1 ? 'opportunity' : 'opportunities'}</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onShowFullPipeline}>Full pipeline</button>
      </div>
      {matches.length === 0 && <p className="muted">No matching opportunities.</p>}
      <div className="mobile-pipeline-list">
        {matches.map((opportunity) => {
          const canEdit = currentUser.role !== 'member' || opportunity.owner_id === currentUser.id;
          return (
            <article key={opportunity.id} className="card mobile-pipeline-card">
              <div className="mobile-pipeline-heading">
                <h2>{opportunity.title}</h2>
                <span className="pill">{STAGE_LABEL_MAP[opportunity.stage]}</span>
              </div>
              <button type="button" className="btn btn-ghost btn-sm"
                onClick={() => onOpenCompany(opportunity.company_id)}>
                {companyNames.get(opportunity.company_id) || 'Open company'}
              </button>
              <p>{ownerNames.get(opportunity.owner_id || '') || 'Unassigned'}</p>
              <p><strong>{opportunity.next_action || 'No next action'}</strong></p>
              {opportunity.next_action_date && <p>Due {formatShortDate(opportunity.next_action_date)}</p>}
              {canEdit && (
                <button type="button" className="btn btn-secondary btn-sm"
                  onClick={() => setEditingId(opportunity.id)}>
                  Edit stage and follow-up
                </button>
              )}
            </article>
          );
        })}
      </div>
      {editing && (
        <OpportunityEditor key={editing.id} opportunity={editing}
          onSave={onUpdateOpportunity} onClose={() => setEditingId(null)} />
      )}
    </section>
  );
}

function OpportunityEditor({ opportunity, onSave, onClose }: {
  opportunity: Opportunity;
  onSave: MobilePipelineProps['onUpdateOpportunity'];
  onClose: () => void;
}) {
  const [stage, setStage] = useState(opportunity.stage);
  const [nextAction, setNextAction] = useState(opportunity.next_action || '');
  const [nextDate, setNextDate] = useState(opportunity.next_action_date || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const active = ACTIVE_STAGES.includes(stage);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (active && (!nextAction.trim() || !nextDate)) {
      setError('Enter a next action and due date for an active opportunity.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(opportunity.id, {
        stage,
        next_action: nextAction.trim(),
        next_action_date: nextDate || null,
      });
      onClose();
    } catch (reason) {
      setError(reason instanceof TypeError
        ? 'Connection lost before the update could be confirmed. You can retry this update.'
        : reason instanceof Error ? reason.message : 'Could not save the opportunity.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      className="mobile-pipeline-dialog"
      ref={(element) => { if (element && !element.open) element.showModal(); }}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
      aria-labelledby="mobile-opportunity-heading"
    >
      <form onSubmit={submit}>
        <h2 id="mobile-opportunity-heading">Edit {opportunity.title}</h2>
        <label>
          <span>Stage</span>
          <select className="select" value={stage} onChange={(event) => setStage(event.target.value as OpportunityStage)}>
            {PIPELINE_STAGES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label>
          <span>Next action</span>
          <input className="input" value={nextAction} required={active}
            onChange={(event) => setNextAction(event.target.value)} />
        </label>
        <label>
          <span>Due date</span>
          <input className="input" type="date" value={nextDate} required={active}
            onChange={(event) => setNextDate(event.target.value)} />
        </label>
        {error && <p role="alert" className="mobile-pipeline-error">{error}</p>}
        <div className="mobile-pipeline-heading">
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </dialog>
  );
}
