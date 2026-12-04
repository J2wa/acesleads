'use client';

import React, { useMemo, useState } from 'react';
import {
  Archive,
  Briefcase,
  CalendarClock,
  Check,
  ExternalLink,
  FileSignature,
  Handshake,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  addDaysIsoDate,
  buildGmailComposeUrl,
  formatShortDate,
  isDueToday,
  isOverdue,
  SERVICE_LINE_MAP,
  SERVICE_LINES,
  todayIsoDate,
} from '@/lib/constants';
import { isPartnerPastOrArchived, isPartnerWorkFinished } from '@/lib/workflow';
import type {
  Company,
  Contact,
  ContractStatus,
  PartnerContract,
  PartnerJob,
  PartnerJobStatus,
  PartnerRecord,
  PartnerStatus,
  ServiceLine,
  TeamMember,
} from '@/lib/types';

interface PartnersViewProps {
  currentUser: TeamMember;
  team: TeamMember[];
  companies: Company[];
  contacts: Contact[];
  partners: PartnerRecord[];
  onOpenCompany: (companyId: string) => void;
  onCreatePartner: (payload: Partial<PartnerRecord>) => Promise<void>;
  onUpdatePartner: (id: string, patch: Partial<PartnerRecord>) => Promise<void>;
  onDeletePartner: (id: string) => Promise<void>;
}

const PARTNER_STATUS_LABELS: Record<PartnerStatus, { label: string; cls: string }> = {
  active: { label: 'Active Partner', cls: 'pill-ok' },
  onboarding: { label: 'Onboarding', cls: 'pill-blue' },
  negotiating: { label: 'Negotiating', cls: 'pill-warn' },
  paused: { label: 'Paused', cls: '' },
  completed: { label: 'Past Partner (Finished)', cls: '' },
  archived: { label: 'Past Partner (Archived)', cls: '' },
};

const CONTRACT_STATUS_LABELS: Record<ContractStatus, { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: '' },
  pending_signature: { label: 'Pending Signature', cls: 'pill-warn' },
  active: { label: 'Active', cls: 'pill-ok' },
  completed: { label: 'Completed', cls: 'pill-blue' },
  expired: { label: 'Expired', cls: 'pill-danger' },
};

const JOB_STATUS_LABELS: Record<PartnerJobStatus, { label: string; cls: string }> = {
  scoping: { label: 'Scoping', cls: '' },
  in_progress: { label: 'In Progress', cls: 'pill-blue' },
  ongoing: { label: 'Ongoing', cls: 'pill-ok' },
  delivered: { label: 'Delivered', cls: 'pill-ok' },
  paused: { label: 'Paused', cls: 'pill-warn' },
};

function genClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Math.random().toString(36).slice(2, 11)}`;
}

export default function PartnersView({
  currentUser,
  team,
  companies,
  contacts,
  partners,
  onOpenCompany,
  onCreatePartner,
  onUpdatePartner,
  onDeletePartner,
}: PartnersViewProps) {
  const [partnerTab, setPartnerTab] = useState<'active' | 'past' | 'all'>('active');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Add / Edit Partner modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<PartnerRecord | null>(null);
  const [linkedCompanyId, setLinkedCompanyId] = useState('');
  const [partnerName, setPartnerName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [status, setStatus] = useState<PartnerStatus>('active');
  const [agreedRate, setAgreedRate] = useState('');
  const [billingCycle, setBillingCycle] = useState('Monthly');
  const [nextAction, setNextAction] = useState('');
  const [nextActionDate, setNextActionDate] = useState(addDaysIsoDate(3));
  const [ownerId, setOwnerId] = useState(currentUser.id);
  const [notes, setNotes] = useState('');
  // Optional initial contract & job when creating
  const [initContractTitle, setInitContractTitle] = useState('');
  const [initContractStatus, setInitContractStatus] = useState<ContractStatus>('active');
  const [initContractUrl, setInitContractUrl] = useState('');
  const [initJobTitle, setInitJobTitle] = useState('');
  const [initJobService, setInitJobService] = useState<ServiceLine>('annotation_data');
  const [initJobRate, setInitJobRate] = useState('');
  const [savingModal, setSavingModal] = useState(false);
  const [modalError, setModalError] = useState('');

  // Inline card editors
  const [editingNextId, setEditingNextId] = useState<string | null>(null);
  const [nextDraftText, setNextDraftText] = useState('');
  const [nextDraftDate, setNextDraftDate] = useState('');

  const [addingContractFor, setAddingContractFor] = useState<string | null>(null);
  const [cTitle, setCTitle] = useState('');
  const [cStatus, setCStatus] = useState<ContractStatus>('active');
  const [cStart, setCStart] = useState(todayIsoDate());
  const [cEnd, setCEnd] = useState('');
  const [cUrl, setCUrl] = useState('');
  const [cNotes, setCNotes] = useState('');

  const [addingJobFor, setAddingJobFor] = useState<string | null>(null);
  const [jTitle, setJTitle] = useState('');
  const [jService, setJService] = useState<ServiceLine>('annotation_data');
  const [jStatus, setJStatus] = useState<PartnerJobStatus>('in_progress');
  const [jRate, setJRate] = useState('');
  const [jNotes, setJNotes] = useState('');

  const activeTeam = useMemo(() => team.filter((m) => m.active), [team]);
  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);

  const stats = useMemo(() => {
    const activePartners = partners.filter((p) => !isPartnerPastOrArchived(p)).length;
    const pastPartners = partners.filter((p) => isPartnerPastOrArchived(p)).length;
    const activeContracts = partners.reduce(
      (acc, p) =>
        acc +
        p.contracts.filter((c) => c.status === 'active' || c.status === 'pending_signature').length,
      0
    );
    const activeJobs = partners.reduce(
      (acc, p) =>
        acc +
        p.jobs.filter(
          (j) => j.status === 'in_progress' || j.status === 'ongoing' || j.status === 'scoping'
        ).length,
      0
    );
    const urgentNext = partners.filter(
      (p) =>
        !isPartnerPastOrArchived(p) &&
        (isOverdue(p.next_action_date) || isDueToday(p.next_action_date))
    ).length;
    return { activePartners, pastPartners, activeContracts, activeJobs, urgentNext };
  }, [partners]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return partners.filter((p) => {
      const isPast = isPartnerPastOrArchived(p);
      if (partnerTab === 'active' && isPast) return false;
      if (partnerTab === 'past' && !isPast) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (q) {
        const hay = [
          p.partner_name,
          p.contact_name,
          p.contact_email,
          p.agreed_rate,
          p.next_action,
          p.notes,
          ...p.contracts.map((c) => `${c.title} ${c.notes}`),
          ...p.jobs.map((j) => `${j.title} ${j.agreed_rate} ${j.scope_notes}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [partners, partnerTab, search, statusFilter]);

  function openAddModal() {
    setEditingPartner(null);
    setLinkedCompanyId('');
    setPartnerName('');
    setContactName('');
    setContactEmail('');
    setWebsite('');
    setStatus('active');
    setAgreedRate('');
    setBillingCycle('Monthly');
    setNextAction('');
    setNextActionDate(addDaysIsoDate(3));
    setOwnerId(currentUser.id);
    setNotes('');
    setInitContractTitle('');
    setInitContractStatus('active');
    setInitContractUrl('');
    setInitJobTitle('');
    setInitJobService('annotation_data');
    setInitJobRate('');
    setModalError('');
    setModalOpen(true);
  }

  function openEditModal(partner: PartnerRecord) {
    setEditingPartner(partner);
    setLinkedCompanyId(partner.company_id || '');
    setPartnerName(partner.partner_name);
    setContactName(partner.contact_name);
    setContactEmail(partner.contact_email);
    setWebsite(partner.website);
    setStatus(partner.status);
    setAgreedRate(partner.agreed_rate);
    setBillingCycle(partner.billing_cycle || 'Monthly');
    setNextAction(partner.next_action);
    setNextActionDate(partner.next_action_date || '');
    setOwnerId(partner.owner_id || currentUser.id);
    setNotes(partner.notes);
    setInitContractTitle('');
    setInitJobTitle('');
    setModalError('');
    setModalOpen(true);
  }

  function handlePickCompany(cid: string) {
    setLinkedCompanyId(cid);
    const comp = companies.find((c) => c.id === cid);
    if (!comp) return;
    setPartnerName(comp.name);
    setWebsite(comp.website || '');
    const compContacts = contacts.filter((c) => c.company_id === cid);
    const primary = compContacts.find((c) => c.is_primary) || compContacts[0];
    if (primary) {
      setContactName(primary.full_name);
      setContactEmail(primary.email || '');
    }
  }

  async function handleSubmitPartner(e: React.FormEvent) {
    e.preventDefault();
    if (!partnerName.trim()) {
      setModalError('Partner name is required.');
      return;
    }
    setSavingModal(true);
    setModalError('');
    try {
      if (editingPartner) {
        await onUpdatePartner(editingPartner.id, {
          company_id: linkedCompanyId || null,
          partner_name: partnerName.trim(),
          contact_name: contactName.trim(),
          contact_email: contactEmail.trim().toLowerCase(),
          website: website.trim(),
          status,
          agreed_rate: agreedRate.trim(),
          billing_cycle: billingCycle.trim(),
          next_action: nextAction.trim(),
          next_action_date: nextActionDate || null,
          owner_id: ownerId || null,
          notes: notes.trim(),
        });
      } else {
        const contracts: PartnerContract[] = initContractTitle.trim()
          ? [
              {
                id: genClientId(),
                title: initContractTitle.trim(),
                status: initContractStatus,
                start_date: todayIsoDate(),
                end_date: '',
                contract_url: initContractUrl.trim(),
                notes: '',
              },
            ]
          : [];
        const jobs: PartnerJob[] = initJobTitle.trim()
          ? [
              {
                id: genClientId(),
                title: initJobTitle.trim(),
                service_line: initJobService,
                status: 'in_progress',
                agreed_rate: initJobRate.trim() || agreedRate.trim(),
                scope_notes: '',
              },
            ]
          : [];

        await onCreatePartner({
          company_id: linkedCompanyId || null,
          partner_name: partnerName.trim(),
          contact_name: contactName.trim(),
          contact_email: contactEmail.trim().toLowerCase(),
          website: website.trim(),
          status,
          agreed_rate: agreedRate.trim(),
          billing_cycle: billingCycle.trim(),
          contracts,
          jobs,
          next_action: nextAction.trim(),
          next_action_date: nextActionDate || null,
          owner_id: ownerId || null,
          notes: notes.trim(),
        });
      }
      setModalOpen(false);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Failed to save partner.');
    } finally {
      setSavingModal(false);
    }
  }

  async function handleSaveNextAction(partner: PartnerRecord) {
    await onUpdatePartner(partner.id, {
      next_action: nextDraftText.trim(),
      next_action_date: nextDraftDate || null,
    });
    setEditingNextId(null);
  }

  async function handleAddContract(partner: PartnerRecord, e: React.FormEvent) {
    e.preventDefault();
    if (!cTitle.trim()) return;
    const nextContracts: PartnerContract[] = [
      ...partner.contracts,
      {
        id: genClientId(),
        title: cTitle.trim(),
        status: cStatus,
        start_date: cStart,
        end_date: cEnd,
        contract_url: cUrl.trim(),
        notes: cNotes.trim(),
      },
    ];
    await onUpdatePartner(partner.id, { contracts: nextContracts });
    setAddingContractFor(null);
    setCTitle('');
    setCUrl('');
    setCNotes('');
  }

  async function handleUpdateContractStatus(
    partner: PartnerRecord,
    contractId: string,
    nextStatus: ContractStatus
  ) {
    const nextContracts = partner.contracts.map((c) =>
      c.id === contractId ? { ...c, status: nextStatus } : c
    );
    await onUpdatePartner(partner.id, { contracts: nextContracts });
  }

  async function handleRemoveContract(partner: PartnerRecord, contractId: string) {
    await onUpdatePartner(partner.id, {
      contracts: partner.contracts.filter((c) => c.id !== contractId),
    });
  }

  async function handleAddJob(partner: PartnerRecord, e: React.FormEvent) {
    e.preventDefault();
    if (!jTitle.trim()) return;
    const nextJobs: PartnerJob[] = [
      ...partner.jobs,
      {
        id: genClientId(),
        title: jTitle.trim(),
        service_line: jService,
        status: jStatus,
        agreed_rate: jRate.trim() || partner.agreed_rate,
        scope_notes: jNotes.trim(),
      },
    ];
    await onUpdatePartner(partner.id, { jobs: nextJobs });
    setAddingJobFor(null);
    setJTitle('');
    setJRate('');
    setJNotes('');
  }

  async function handleUpdateJobStatus(
    partner: PartnerRecord,
    jobId: string,
    nextStatus: PartnerJobStatus
  ) {
    const nextJobs = partner.jobs.map((j) =>
      j.id === jobId ? { ...j, status: nextStatus } : j
    );
    await onUpdatePartner(partner.id, { jobs: nextJobs });
  }

  async function handleRemoveJob(partner: PartnerRecord, jobId: string) {
    await onUpdatePartner(partner.id, {
      jobs: partner.jobs.filter((j) => j.id !== jobId),
    });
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
            <span className="kicker-muted">06 /</span> PARTNERS, CONTRACTS &amp; JOBS
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Track every partner, <span className="serif">contract, job &amp; rate.</span>
          </h2>
        </div>

        <button type="button" className="btn btn-primary" onClick={openAddModal}>
          <Plus size={15} /> Add Partner
        </button>
      </div>

      {/* KPI Strip */}
      <div className="kpi-grid-4">
        <div className="kpi-card">
          <div className="kpi-label">Active Partners</div>
          <div className="kpi-value">{stats.activePartners}</div>
          <div className="kpi-sub">{partners.length} total tracked</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active / Pending Contracts</div>
          <div className="kpi-value">{stats.activeContracts}</div>
          <div className="kpi-sub">MSAs, SOWs &amp; NDAs</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active Jobs &amp; Projects</div>
          <div className="kpi-value">{stats.activeJobs}</div>
          <div className="kpi-sub">
            {stats.urgentNext > 0
              ? `${stats.urgentNext} next step${stats.urgentNext === 1 ? '' : 's'} due now`
              : 'Across all ACES service lines'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Past / Archived Partners</div>
          <div className="kpi-value">{stats.pastPartners}</div>
          <div className="kpi-sub">Finished contracts &amp; projects</div>
        </div>
      </div>

      {/* Active vs Past Partners / Archive Tabs */}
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
            className={`tab-btn ${partnerTab === 'active' ? 'active' : ''}`}
            onClick={() => setPartnerTab('active')}
          >
            Active Partners ({stats.activePartners})
          </button>
          <button
            type="button"
            className={`tab-btn ${partnerTab === 'past' ? 'active' : ''}`}
            onClick={() => setPartnerTab('past')}
          >
            <Archive size={12} style={{ marginRight: 5, verticalAlign: '-1px' }} />
            Past Partners / Archive ({stats.pastPartners})
          </button>
          <button
            type="button"
            className={`tab-btn ${partnerTab === 'all' ? 'active' : ''}`}
            onClick={() => setPartnerTab('all')}
          >
            All ({partners.length})
          </button>
        </div>
        <span className="muted" style={{ fontSize: 12 }}>
          When a partnership, contract, or project finishes, archive it to <strong>Past Partners</strong>.
        </span>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap">
          <Search size={14} />
          <input
            className="input"
            placeholder="Search partner, contract, job, agreed rate, or next step…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All partner statuses</option>
          <option value="active">Active Partner</option>
          <option value="onboarding">Onboarding</option>
          <option value="negotiating">Negotiating</option>
          <option value="paused">Paused</option>
          <option value="completed">Past Partner (Finished)</option>
          <option value="archived">Past Partner (Archived)</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <section className="card card-pad" style={{ textAlign: 'center', padding: '40px 24px' }}>
          <Handshake size={32} style={{ color: 'var(--blue)', marginBottom: 10 }} />
          <h3 style={{ margin: '0 0 6px', fontSize: 18, color: 'var(--ink)' }}>
            {partnerTab === 'past'
              ? 'No past / archived partners yet'
              : partners.length === 0
                ? 'No partners added yet'
                : 'No partners match your filter'}
          </h3>
          <p className="muted" style={{ maxWidth: 480, margin: '0 auto 16px', fontSize: 13.5 }}>
            {partnerTab === 'past'
              ? 'When a partnership, contract, or project finishes, click "Past Partner / Archive" on any active partner to keep your completed history here.'
              : 'Add your active clients and delivery partners here to keep all contracts, active jobs, agreed rates, and what you need to do next in one organized place.'}
          </p>
          {partnerTab !== 'past' && (
            <button type="button" className="btn btn-primary" onClick={openAddModal}>
              <Plus size={15} /> Add Partner
            </button>
          )}
        </section>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {filtered.map((partner) => {
            const owner = partner.owner_id ? teamMap.get(partner.owner_id) : null;
            const statusMeta = PARTNER_STATUS_LABELS[partner.status] || PARTNER_STATUS_LABELS.active;
            const isPast = isPartnerPastOrArchived(partner);
            const workFinished = !isPast && isPartnerWorkFinished(partner);
            const overdue = !isPast && isOverdue(partner.next_action_date);
            const dueToday = !isPast && isDueToday(partner.next_action_date);
            const isEditingNext = editingNextId === partner.id;

            return (
              <section key={partner.id} className="card partner-card">
                {/* Partner Header */}
                <div className="partner-card-head">
                  <div style={{ minWidth: 240, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {partner.company_id ? (
                        <button
                          type="button"
                          onClick={() => onOpenCompany(partner.company_id!)}
                          style={{
                            border: 0,
                            background: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            fontSize: 18,
                            fontWeight: 800,
                            color: 'var(--ink)',
                          }}
                          title="Open linked company drawer"
                        >
                          {partner.partner_name}
                        </button>
                      ) : (
                        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--ink)' }}>
                          {partner.partner_name}
                        </h3>
                      )}
                      <span className={`pill ${statusMeta.cls}`}>{statusMeta.label}</span>
                      {partner.agreed_rate && (
                        <span className="pill pill-blue mono">
                          Rate: {partner.agreed_rate}
                          {partner.billing_cycle ? ` · ${partner.billing_cycle}` : ''}
                        </span>
                      )}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                        marginTop: 5,
                        fontSize: 12.5,
                        color: 'var(--muted)',
                      }}
                    >
                      {partner.contact_name && (
                        <span>
                          Contact: <strong style={{ color: 'var(--ink-2)' }}>{partner.contact_name}</strong>
                        </span>
                      )}
                      {partner.contact_email && (
                        <a
                          href={buildGmailComposeUrl({ to: partner.contact_email })}
                          target="_blank"
                          rel="noreferrer"
                          className="mono"
                          style={{
                            color: 'var(--blue)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <Mail size={12} /> {partner.contact_email}
                        </a>
                      )}
                      {partner.website && (
                        <a
                          href={
                            /^https?:\/\//i.test(partner.website)
                              ? partner.website
                              : `https://${partner.website}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: 'var(--blue)' }}
                        >
                          Website ↗
                        </a>
                      )}
                      {owner && <span>Lead: {owner.full_name}</span>}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <select
                      aria-label="Partner status"
                      className="select"
                      style={{ width: 155, padding: '5px 8px', fontSize: 12 }}
                      value={partner.status}
                      onChange={(e) =>
                        onUpdatePartner(partner.id, { status: e.target.value as PartnerStatus })
                      }
                    >
                      <option value="active">Active Partner</option>
                      <option value="onboarding">Onboarding</option>
                      <option value="negotiating">Negotiating</option>
                      <option value="paused">Paused</option>
                      <option value="completed">Past (Finished)</option>
                      <option value="archived">Past (Archived)</option>
                    </select>
                    {isPast ? (
                      <button
                        type="button"
                        className="btn btn-ok btn-sm"
                        onClick={() => onUpdatePartner(partner.id, { status: 'active' })}
                        title="Move back to Active Partners"
                      >
                        <RotateCcw size={13} /> Reactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onUpdatePartner(partner.id, { status: 'completed' })}
                        title="Partnership, contract, or project finished — move to Past Partners / Archive"
                      >
                        <Archive size={13} /> Past Partner
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => openEditModal(partner)}
                      title="Edit partner details & agreed rate"
                    >
                      <Pencil size={13} /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="Delete partner"
                      onClick={() => {
                        if (window.confirm(`Remove partner "${partner.partner_name}"?`)) {
                          onDeletePartner(partner.id);
                        }
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                {workFinished && (
                  <div
                    className="partner-next-bar"
                    style={{
                      background: '#eaf7f1',
                      borderBottomColor: 'rgba(15, 157, 107, 0.25)',
                    }}
                  >
                    <span style={{ fontSize: 12.5, color: 'var(--ink)' }}>
                      <strong>All contracts &amp; jobs finished!</strong> Move{' '}
                      <strong>{partner.partner_name}</strong> to <strong>Past Partners / Archive</strong>?
                    </span>
                    <button
                      type="button"
                      className="btn btn-ok btn-sm"
                      onClick={() => onUpdatePartner(partner.id, { status: 'completed' })}
                    >
                      <Archive size={12} /> Move to Past Partners
                    </button>
                  </div>
                )}

                {/* What I Need To Do Next */}
                <div
                  className={`partner-next-bar ${
                    overdue ? 'partner-next-overdue' : dueToday ? 'partner-next-today' : ''
                  }`}
                >
                  {isEditingNext ? (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', width: '100%' }}>
                      <input
                        className="input"
                        style={{ flex: 1, minWidth: 220 }}
                        placeholder="What do you need to do next for this partner?"
                        value={nextDraftText}
                        onChange={(e) => setNextDraftText(e.target.value)}
                      />
                      <input
                        type="date"
                        className="input"
                        style={{ width: 155 }}
                        value={nextDraftDate}
                        onChange={(e) => setNextDraftDate(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleSaveNextAction(partner)}
                      >
                        <Check size={13} /> Save
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEditingNextId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 }}>
                        <CalendarClock size={15} style={{ color: overdue ? 'var(--danger)' : 'var(--blue)' }} />
                        <span style={{ fontSize: 13 }}>
                          <strong>What I need to do next:</strong>{' '}
                          {partner.next_action || (
                            <span className="muted">No next step recorded yet</span>
                          )}
                        </span>
                        {partner.next_action_date && (
                          <span
                            className={`pill mono ${
                              overdue ? 'pill-danger' : dueToday ? 'pill-warn' : ''
                            }`}
                            style={{ fontSize: 11 }}
                          >
                            {overdue ? 'Overdue · ' : dueToday ? 'Due Today · ' : 'Due '}
                            {formatShortDate(partner.next_action_date)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setEditingNextId(partner.id);
                          setNextDraftText(partner.next_action || '');
                          setNextDraftDate(partner.next_action_date || addDaysIsoDate(3));
                        }}
                      >
                        Update Next Step
                      </button>
                    </>
                  )}
                </div>

                {/* Contracts & Jobs Two-Column Grid */}
                <div className="partner-sections">
                  {/* Contracts */}
                  <div className="partner-subpanel">
                    <div className="partner-subpanel-head">
                      <span className="partner-subpanel-title">
                        <FileSignature size={14} /> Contracts ({partner.contracts.length})
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setAddingContractFor(addingContractFor === partner.id ? null : partner.id);
                          setCTitle('');
                          setCStatus('active');
                          setCStart(todayIsoDate());
                          setCEnd('');
                          setCUrl('');
                          setCNotes('');
                        }}
                      >
                        <Plus size={13} /> Add Contract
                      </button>
                    </div>

                    {addingContractFor === partner.id && (
                      <form onSubmit={(e) => handleAddContract(partner, e)} className="partner-inline-form">
                        <input
                          className="input"
                          required
                          placeholder="Contract title (e.g. MSA + Q4 Audio Eval SOW) *"
                          value={cTitle}
                          onChange={(e) => setCTitle(e.target.value)}
                        />
                        <div className="form-grid">
                          <select
                            className="select"
                            value={cStatus}
                            onChange={(e) => setCStatus(e.target.value as ContractStatus)}
                          >
                            <option value="draft">Draft</option>
                            <option value="pending_signature">Pending Signature</option>
                            <option value="active">Active</option>
                            <option value="completed">Completed</option>
                            <option value="expired">Expired</option>
                          </select>
                          <input
                            className="input"
                            placeholder="Contract Doc / PDF link (optional)"
                            value={cUrl}
                            onChange={(e) => setCUrl(e.target.value)}
                          />
                          <input
                            type="date"
                            className="input"
                            value={cStart}
                            onChange={(e) => setCStart(e.target.value)}
                            title="Start date"
                          />
                          <input
                            type="date"
                            className="input"
                            value={cEnd}
                            onChange={(e) => setCEnd(e.target.value)}
                            title="End date (optional)"
                          />
                        </div>
                        <input
                          className="input"
                          placeholder="Key terms / payment notes (optional)"
                          value={cNotes}
                          onChange={(e) => setCNotes(e.target.value)}
                        />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setAddingContractFor(null)}
                          >
                            Cancel
                          </button>
                          <button type="submit" className="btn btn-primary btn-sm">
                            Save Contract
                          </button>
                        </div>
                      </form>
                    )}

                    {partner.contracts.length === 0 ? (
                      <div className="muted" style={{ fontSize: 12.5, padding: '8px 0' }}>
                        No contracts logged yet. Click <strong>Add Contract</strong> to record MSA,
                        SOW, or NDA details.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {partner.contracts.map((ct) => {
                          const cMeta = CONTRACT_STATUS_LABELS[ct.status] || CONTRACT_STATUS_LABELS.active;
                          return (
                            <div key={ct.id} className="partner-item-row">
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <strong style={{ fontSize: 13, color: 'var(--ink)' }}>{ct.title}</strong>
                                  <span className={`pill ${cMeta.cls}`} style={{ fontSize: 10.5 }}>
                                    {cMeta.label}
                                  </span>
                                </div>
                                <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                                  {ct.start_date ? `Start ${formatShortDate(ct.start_date)}` : 'No start date'}
                                  {ct.end_date ? ` → End ${formatShortDate(ct.end_date)}` : ''}
                                  {ct.contract_url && (
                                    <>
                                      {' · '}
                                      <a
                                        href={
                                          /^https?:\/\//i.test(ct.contract_url)
                                            ? ct.contract_url
                                            : `https://${ct.contract_url}`
                                        }
                                        target="_blank"
                                        rel="noreferrer"
                                        style={{ color: 'var(--blue)', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                                      >
                                        Open doc <ExternalLink size={10} />
                                      </a>
                                    </>
                                  )}
                                </div>
                                {ct.notes && (
                                  <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 3 }}>
                                    {ct.notes}
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                <select
                                  aria-label="Contract status"
                                  className="select"
                                  style={{ width: 125, padding: '3px 6px', fontSize: 11.5 }}
                                  value={ct.status}
                                  onChange={(e) =>
                                    handleUpdateContractStatus(
                                      partner,
                                      ct.id,
                                      e.target.value as ContractStatus
                                    )
                                  }
                                >
                                  <option value="draft">Draft</option>
                                  <option value="pending_signature">Pending Sign</option>
                                  <option value="active">Active</option>
                                  <option value="completed">Completed</option>
                                  <option value="expired">Expired</option>
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  title="Remove contract"
                                  onClick={() => handleRemoveContract(partner, ct.id)}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Jobs & Agreed Rates */}
                  <div className="partner-subpanel">
                    <div className="partner-subpanel-head">
                      <span className="partner-subpanel-title">
                        <Briefcase size={14} /> Jobs &amp; Agreed Rates ({partner.jobs.length})
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setAddingJobFor(addingJobFor === partner.id ? null : partner.id);
                          setJTitle('');
                          setJService('annotation_data');
                          setJStatus('in_progress');
                          setJRate(partner.agreed_rate || '');
                          setJNotes('');
                        }}
                      >
                        <Plus size={13} /> Add Job
                      </button>
                    </div>

                    {addingJobFor === partner.id && (
                      <form onSubmit={(e) => handleAddJob(partner, e)} className="partner-inline-form">
                        <input
                          className="input"
                          required
                          placeholder="Job / deliverable title (e.g. Tagalog Speech Eval Batch 1) *"
                          value={jTitle}
                          onChange={(e) => setJTitle(e.target.value)}
                        />
                        <div className="form-grid">
                          <select
                            className="select"
                            value={jService}
                            onChange={(e) => setJService(e.target.value as ServiceLine)}
                          >
                            {SERVICE_LINES.map((sl) => (
                              <option key={sl.id} value={sl.id}>
                                {sl.label}
                              </option>
                            ))}
                          </select>
                          <input
                            className="input"
                            placeholder="Agreed rate (e.g. $25/hr, $0.85/clip)"
                            value={jRate}
                            onChange={(e) => setJRate(e.target.value)}
                          />
                        </div>
                        <div className="form-grid">
                          <select
                            className="select"
                            value={jStatus}
                            onChange={(e) => setJStatus(e.target.value as PartnerJobStatus)}
                          >
                            <option value="scoping">Scoping</option>
                            <option value="in_progress">In Progress</option>
                            <option value="ongoing">Ongoing</option>
                            <option value="delivered">Delivered</option>
                            <option value="paused">Paused</option>
                          </select>
                          <input
                            className="input"
                            placeholder="Scope / volume / SLA notes"
                            value={jNotes}
                            onChange={(e) => setJNotes(e.target.value)}
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setAddingJobFor(null)}
                          >
                            Cancel
                          </button>
                          <button type="submit" className="btn btn-primary btn-sm">
                            Save Job
                          </button>
                        </div>
                      </form>
                    )}

                    {partner.jobs.length === 0 ? (
                      <div className="muted" style={{ fontSize: 12.5, padding: '8px 0' }}>
                        No jobs added yet. Click <strong>Add Job</strong> to track deliverables and
                        per-job agreed rates.
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {partner.jobs.map((job) => {
                          const jMeta = JOB_STATUS_LABELS[job.status] || JOB_STATUS_LABELS.in_progress;
                          return (
                            <div key={job.id} className="partner-item-row">
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <strong style={{ fontSize: 13, color: 'var(--ink)' }}>{job.title}</strong>
                                  <span className="pill pill-blue" style={{ fontSize: 10.5 }}>
                                    {SERVICE_LINE_MAP[job.service_line]?.shortLabel || job.service_line}
                                  </span>
                                  {job.agreed_rate && (
                                    <span className="pill pill-ok mono" style={{ fontSize: 10.5 }}>
                                      {job.agreed_rate}
                                    </span>
                                  )}
                                  <span className={`pill ${jMeta.cls}`} style={{ fontSize: 10.5 }}>
                                    {jMeta.label}
                                  </span>
                                </div>
                                {job.scope_notes && (
                                  <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 3 }}>
                                    {job.scope_notes}
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                <select
                                  aria-label="Job status"
                                  className="select"
                                  style={{ width: 115, padding: '3px 6px', fontSize: 11.5 }}
                                  value={job.status}
                                  onChange={(e) =>
                                    handleUpdateJobStatus(
                                      partner,
                                      job.id,
                                      e.target.value as PartnerJobStatus
                                    )
                                  }
                                >
                                  <option value="scoping">Scoping</option>
                                  <option value="in_progress">In Progress</option>
                                  <option value="ongoing">Ongoing</option>
                                  <option value="delivered">Delivered</option>
                                  <option value="paused">Paused</option>
                                </select>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  title="Remove job"
                                  onClick={() => handleRemoveJob(partner, job.id)}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {partner.notes && (
                  <div
                    style={{
                      padding: '10px 18px',
                      borderTop: '1px solid var(--line)',
                      fontSize: 12.5,
                      color: 'var(--muted)',
                      background: '#fafbfe',
                    }}
                  >
                    <strong style={{ color: 'var(--ink-2)' }}>Partner Notes:</strong> {partner.notes}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Add / Edit Partner Modal */}
      {modalOpen && (
        <div className="overlay" onClick={() => setModalOpen(false)}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">
                  <Handshake size={13} /> PARTNERS &amp; CONTRACTS
                </p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  {editingPartner ? `Edit Partner · ${editingPartner.partner_name}` : 'Add New Partner'}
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

            <form onSubmit={handleSubmitPartner}>
              <div className="modal-body">
                {modalError && <div className="banner banner-danger">{modalError}</div>}

                <div className="form-grid">
                  <div className="field">
                    <label>Link Existing CRM Company (optional)</label>
                    <select
                      className="select"
                      value={linkedCompanyId}
                      onChange={(e) => handlePickCompany(e.target.value)}
                    >
                      <option value="">None — standalone partner</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="field">
                    <label>Partner Name *</label>
                    <input
                      className="input"
                      required
                      placeholder="e.g. Acme Robotics AI"
                      value={partnerName}
                      onChange={(e) => setPartnerName(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Primary Contact Name</label>
                    <input
                      className="input"
                      placeholder="e.g. Jane Doe"
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Primary Contact Email</label>
                    <input
                      type="email"
                      className="input"
                      placeholder="e.g. partnerships@acme.ai"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Agreed Rate *</label>
                    <input
                      className="input"
                      placeholder="e.g. $28/hr, $0.85/task, or $4,500/mo"
                      value={agreedRate}
                      onChange={(e) => setAgreedRate(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Billing Cycle</label>
                    <input
                      className="input"
                      placeholder="e.g. Monthly, Bi-weekly, Per milestone"
                      value={billingCycle}
                      onChange={(e) => setBillingCycle(e.target.value)}
                    />
                  </div>

                  <div className="field">
                    <label>Partner Status</label>
                    <select
                      className="select"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as PartnerStatus)}
                    >
                      <option value="active">Active Partner</option>
                      <option value="onboarding">Onboarding</option>
                      <option value="negotiating">Negotiating</option>
                      <option value="paused">Paused</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>ACES Lead / Owner</label>
                    <select
                      className="select"
                      value={ownerId}
                      onChange={(e) => setOwnerId(e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {activeTeam.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    background: 'var(--blue-tint)',
                    border: '1px solid var(--line-2)',
                  }}
                >
                  <div className="form-grid">
                    <div className="field">
                      <label>What I Need To Do Next</label>
                      <input
                        className="input"
                        placeholder="e.g. Send signed SOW + schedule 50-sample kickoff"
                        value={nextAction}
                        onChange={(e) => setNextAction(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Next Action Due Date</label>
                      <input
                        type="date"
                        className="input"
                        value={nextActionDate}
                        onChange={(e) => setNextActionDate(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {!editingPartner && (
                  <div className="form-grid">
                    <div className="field">
                      <label>First Contract Title (optional)</label>
                      <input
                        className="input"
                        placeholder="e.g. MSA + Audio Eval SOW #1"
                        value={initContractTitle}
                        onChange={(e) => setInitContractTitle(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Contract Doc URL (optional)</label>
                      <input
                        className="input"
                        placeholder="https://docs.google.com/..."
                        value={initContractUrl}
                        onChange={(e) => setInitContractUrl(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>First Job / Deliverable (optional)</label>
                      <input
                        className="input"
                        placeholder="e.g. Tagalog Speech Evaluation Batch 1"
                        value={initJobTitle}
                        onChange={(e) => setInitJobTitle(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>Job Service Line &amp; Rate</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <select
                          className="select"
                          style={{ flex: 1 }}
                          value={initJobService}
                          onChange={(e) => setInitJobService(e.target.value as ServiceLine)}
                        >
                          {SERVICE_LINES.map((sl) => (
                            <option key={sl.id} value={sl.id}>
                              {sl.shortLabel}
                            </option>
                          ))}
                        </select>
                        <input
                          className="input"
                          style={{ width: 130 }}
                          placeholder="Job rate"
                          value={initJobRate}
                          onChange={(e) => setInitJobRate(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="form-grid">
                  <div className="field">
                    <label>Website (optional)</label>
                    <input
                      className="input"
                      placeholder="https://partner.com"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Notes (optional)</label>
                    <input
                      className="input"
                      placeholder="SLA expectations, invoice contact, special terms…"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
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
                <button type="submit" className="btn btn-primary" disabled={savingModal}>
                  {savingModal ? 'Saving…' : editingPartner ? 'Save Partner Changes' : 'Create Partner'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
