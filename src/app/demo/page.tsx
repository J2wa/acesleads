'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Kanban,
  ListChecks,
  Mail,
  Plus,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { InteractiveAcesLogo } from '@/components/AcesLoader';

type DemoStage = 'new' | 'qualified' | 'proposal_pilot' | 'won';
type DemoServiceLine = 'annotation_data' | 'model_evaluation' | 'business_systems' | 'ai_agents';
type PitchTone = 'founder' | 'concise' | 'technical';

interface DemoLead {
  id: string;
  company: string;
  domain: string;
  contactName: string;
  contactRole: string;
  contactEmail: string;
  serviceLine: DemoServiceLine;
  serviceFocus: string;
  stage: DemoStage;
  priority: 'P0' | 'P1' | 'P2';
  valueUsd: number;
  owner: string;
  source: string;
  buyingSignal: string;
  nextAction: string;
  dueLabel: string;
  completed?: boolean;
}

const STAGES: Array<{ id: DemoStage; label: string; short: string }> = [
  { id: 'new', label: 'New Inbound', short: 'New' },
  { id: 'qualified', label: 'Qualified', short: 'Qualified' },
  { id: 'proposal_pilot', label: 'Proposal / Pilot', short: 'Pilot' },
  { id: 'won', label: 'Won', short: 'Won' },
];

const SERVICE_META: Record<DemoServiceLine, { label: string; code: string }> = {
  annotation_data: { label: 'Annotation & Data', code: '01' },
  model_evaluation: { label: 'Model Evaluation', code: '02' },
  business_systems: { label: 'Business Systems', code: '03' },
  ai_agents: { label: 'AI Agents', code: '04' },
};

const INITIAL_LEADS: DemoLead[] = [
  {
    id: 'demo-1',
    company: 'VoxSEA Labs',
    domain: 'voxsea.example',
    contactName: 'Hannah Reyes',
    contactRole: 'Head of Speech AI',
    contactEmail: 'hannah@voxsea.example',
    serviceLine: 'model_evaluation',
    serviceFocus: 'Tagalog & English Speech MOS Evaluation',
    stage: 'proposal_pilot',
    priority: 'P0',
    valueUsd: 48000,
    owner: 'Maya',
    source: 'Inbound · acesintelligence.xyz',
    buyingSignal: 'Requested 50-sample Taglish code-switching MOS & CMOS pilot before Q1 voice rollout.',
    nextAction: 'Send revised 50-sample pilot SOW & rubric pack',
    dueLabel: 'Due today',
  },
  {
    id: 'demo-2',
    company: 'MedSight Diagnostics AI',
    domain: 'medsight.example',
    contactName: 'Dr. Liam Chen',
    contactRole: 'VP Clinical Safety',
    contactEmail: 'lchen@medsight.example',
    serviceLine: 'annotation_data',
    serviceFocus: 'Clinical VLM Grounding & Safety RLHF',
    stage: 'qualified',
    priority: 'P0',
    valueUsd: 64000,
    owner: 'Carlo',
    source: 'Inbound · acesintelligence.xyz/services/vlm-evaluation',
    buyingSignal: 'Needs credentialed clinical reviewers for step-level radiology VLM adjudication.',
    nextAction: 'Share anonymized clinician bench credentials & sample JSONL',
    dueLabel: 'Due today',
  },
  {
    id: 'demo-3',
    company: 'Solis Pacific Supply',
    domain: 'solispacific.example',
    contactName: 'Marco Tan',
    contactRole: 'Operations Director',
    contactEmail: 'marco@solispacific.example',
    serviceLine: 'business_systems',
    serviceFocus: 'Cross-Border Wholesale Portal & Quote CRM',
    stage: 'new',
    priority: 'P0',
    valueUsd: 18500,
    owner: 'Joshua',
    source: 'Inbound · business.acesintelligence.xyz',
    buyingSignal: 'Submitted wholesale B2B inquiry for automated RFQ quoting & inventory sync.',
    nextAction: 'Respond to inbound inquiry within 24h & schedule walkthrough',
    dueLabel: 'Due today',
  },
  {
    id: 'demo-4',
    company: 'Atelier Maris Studio',
    domain: 'ateliermaris.example',
    contactName: 'Camille Navarro',
    contactRole: 'Founder',
    contactEmail: 'camille@ateliermaris.example',
    serviceLine: 'ai_agents',
    serviceFocus: 'Instagram DM & Booking Concierge Agent',
    stage: 'new',
    priority: 'P1',
    valueUsd: 7200,
    owner: 'Maya',
    source: 'Inbound · agents.acesintelligence.xyz',
    buyingSignal: '400+ monthly IG DMs asking for side-by-side stylist slots; wants guardrail escalation.',
    nextAction: 'Send interactive Booking Concierge sandbox link',
    dueLabel: 'Tomorrow',
  },
  {
    id: 'demo-5',
    company: 'LexBridge Legal Ops',
    domain: 'lexbridge.example',
    contactName: 'Atty. Sofia Gomez',
    contactRole: 'Managing Partner',
    contactEmail: 'sofia@lexbridge.example',
    serviceLine: 'ai_agents',
    serviceFocus: 'Contract Triage & Clause Escalation Agent',
    stage: 'qualified',
    priority: 'P1',
    valueUsd: 26000,
    owner: 'Carlo',
    source: 'AI Discovery · Signal Scan',
    buyingSignal: 'Hiring legal ops analysts; exploring private-API agent for NDA redlining.',
    nextAction: 'Confirm private VPC / Bedrock deployment requirements',
    dueLabel: 'In 2 days',
  },
  {
    id: 'demo-6',
    company: 'Bayan Roast & Goods',
    domain: 'bayanroast.example',
    contactName: 'Miguel Bautista',
    contactRole: 'General Manager',
    contactEmail: 'miguel@bayanroast.example',
    serviceLine: 'business_systems',
    serviceFocus: 'Multi-Branch Retail POS & Reorder Assistant',
    stage: 'won',
    priority: 'P1',
    valueUsd: 14000,
    owner: 'Joshua',
    source: 'Inbound · business.acesintelligence.xyz',
    buyingSignal: 'Signed rollout across 4 café branches with automated weekend oat milk PO drafts.',
    nextAction: 'Kick off branch POS onboarding checklist',
    dueLabel: 'Closed Won',
    completed: true,
  },
];

function buildPitch(lead: DemoLead, tone: PitchTone): { subject: string; body: string } {
  const first = lead.contactName.split(' ')[0] || 'there';
  if (tone === 'concise') {
    return {
      subject: `Quick follow-up: ${lead.serviceFocus} for ${lead.company}`,
      body: `Hi ${first},\n\nSaw your note regarding ${lead.serviceFocus.toLowerCase()} at ${lead.company}. Before scaling anything, we can turn around a concrete, inspectable pilot sample your team can challenge directly.\n\nAre you open to a 15-minute scoping call this week?\n\nBest,\n${lead.owner} · ACES Intelligence`,
    };
  }
  if (tone === 'technical') {
    return {
      subject: `Rubric & architecture scope — ${lead.company} (${SERVICE_META[lead.serviceLine].label})`,
      body: `Hi ${first},\n\nFollowing up on ${lead.serviceFocus} for ${lead.company}.\n\nOur workflow starts with a calibrated pilot package:\n• Co-designed evaluation/workflow rubric covering edge cases and escalation rules\n• Multi-stage human QA review with documented rationales per item\n• Structured JSONL / CRM handoff compatible with your existing stack\n\nHappy to share a sample output schema ahead of a quick technical walkthrough.\n\nRegards,\n${lead.owner} · ACES Intelligence`,
    };
  }
  return {
    subject: `Proof before scale for ${lead.company} — ${lead.serviceFocus}`,
    body: `Hi ${first},\n\nThanks for connecting with ACES Intelligence around ${lead.serviceFocus}. Based on what stands out for ${lead.company} (${lead.buyingSignal.toLowerCase()}), I’d love to start by putting something concrete in front of your team before any long-term commitment.\n\nWhether that’s a 50-sample evaluated pilot or a working workflow tested against last week’s real edge cases, your team inspects and challenges the output first.\n\nWould Thursday or Friday work for a quick 15-minute alignment?\n\nWarmly,\n${lead.owner} · ACES Intelligence`,
  };
}

function formatMoney(n: number): string {
  return `$${n.toLocaleString('en-US')}`;
}

export default function LeadsDemoPage() {
  const [leads, setLeads] = useState<DemoLead[]>(INITIAL_LEADS);
  const [selectedId, setSelectedId] = useState<string>(INITIAL_LEADS[0].id);
  const [activeTab, setActiveTab] = useState<'board' | 'simulate' | 'queue'>('board');
  const [pitchTone, setPitchTone] = useState<PitchTone>('founder');
  const [copiedPitch, setCopiedPitch] = useState(false);

  // Inbound simulator form state
  const [simCompany, setSimCompany] = useState('');
  const [simContact, setSimContact] = useState('');
  const [simEmail, setSimEmail] = useState('');
  const [simService, setSimService] = useState<DemoServiceLine>('ai_agents');
  const [simBrief, setSimBrief] = useState('');
  const [simBanner, setSimBanner] = useState('');

  const selectedLead = useMemo(
    () => leads.find((l) => l.id === selectedId) || leads[0],
    [leads, selectedId]
  );

  const metrics = useMemo(() => {
    const active = leads.filter((l) => l.stage !== 'won');
    const won = leads.filter((l) => l.stage === 'won');
    const dueToday = leads.filter((l) => l.dueLabel === 'Due today' && !l.completed);
    return {
      activeValue: active.reduce((sum, l) => sum + l.valueUsd, 0),
      wonValue: won.reduce((sum, l) => sum + l.valueUsd, 0),
      openCount: active.length,
      dueTodayCount: dueToday.length,
    };
  }, [leads]);

  const pitch = useMemo(
    () => buildPitch(selectedLead, pitchTone),
    [selectedLead, pitchTone]
  );

  function moveStage(leadId: string, dir: -1 | 1) {
    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== leadId) return l;
        const idx = STAGES.findIndex((s) => s.id === l.stage);
        const nextIdx = Math.max(0, Math.min(STAGES.length - 1, idx + dir));
        const nextStage = STAGES[nextIdx].id;
        return {
          ...l,
          stage: nextStage,
          dueLabel: nextStage === 'won' ? 'Closed Won' : l.dueLabel === 'Closed Won' ? 'Due today' : l.dueLabel,
          completed: nextStage === 'won' ? true : l.completed,
        };
      })
    );
  }

  function toggleTaskDone(leadId: string) {
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, completed: !l.completed } : l))
    );
  }

  function handleSimulateInbound(e: React.FormEvent) {
    e.preventDefault();
    const company = simCompany.trim() || 'Northstar Health AI';
    const contact = simContact.trim() || 'Alex Rivera';
    const email = simEmail.trim() || 'alex@northstar.example';
    const brief =
      simBrief.trim() ||
      'Looking to automate customer inquiry triage and qualify high-value inbound leads directly into our CRM.';

    const sourceMap: Record<DemoServiceLine, string> = {
      annotation_data: 'Inbound · acesintelligence.xyz',
      model_evaluation: 'Inbound · acesintelligence.xyz',
      business_systems: 'Inbound · business.acesintelligence.xyz',
      ai_agents: 'Inbound · agents.acesintelligence.xyz',
    };
    const estValueMap: Record<DemoServiceLine, number> = {
      annotation_data: 35000,
      model_evaluation: 42000,
      business_systems: 16000,
      ai_agents: 12000,
    };

    const newLead: DemoLead = {
      id: `demo-sim-${Date.now()}`,
      company,
      domain: email.includes('@') ? email.split('@')[1] : 'prospect.example',
      contactName: contact,
      contactRole: 'Inbound Inquiry',
      contactEmail: email,
      serviceLine: simService,
      serviceFocus: `${SERVICE_META[simService].label} Inquiry`,
      stage: 'new',
      priority: 'P0',
      valueUsd: estValueMap[simService],
      owner: 'Joshua',
      source: sourceMap[simService],
      buyingSignal: brief.slice(0, 140),
      nextAction: `Respond to inbound inquiry from ${contact} within 24h`,
      dueLabel: 'Due today',
      completed: false,
    };

    setLeads((prev) => [newLead, ...prev]);
    setSelectedId(newLead.id);
    setSimBanner(`Captured "${company}" as a P0 opportunity in New Inbound (auto-assigned to Joshua).`);
    setSimCompany('');
    setSimContact('');
    setSimEmail('');
    setSimBrief('');
    setActiveTab('board');
  }

  async function handleCopyPitch() {
    try {
      await navigator.clipboard.writeText(`Subject: ${pitch.subject}\n\n${pitch.body}`);
      setCopiedPitch(true);
      setTimeout(() => setCopiedPitch(false), 2000);
    } catch {
      setCopiedPitch(false);
    }
  }

  function handleResetDemo() {
    setLeads(INITIAL_LEADS);
    setSelectedId(INITIAL_LEADS[0].id);
    setSimBanner('');
  }

  const stageIndex = STAGES.findIndex((s) => s.id === selectedLead.stage);

  return (
    <div className="demo-page">
      {/* Top Bar */}
      <header className="demo-topbar">
        <div className="demo-container demo-topbar-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
            <Link href="/login" className="aces-brand" aria-label="ACES Leads Demo">
              <InteractiveAcesLogo size={40} animate={false} />
              <span>
                ACES<br />INTELLIGENCE
                <span className="aces-brand-sub">LEADS SYSTEM DEMO</span>
              </span>
            </Link>
            <span className="pill pill-blue mono demo-badge">Interactive Sandbox</span>
          </div>

          <div className="demo-topbar-actions">
            <Link href="/login" className="btn btn-ghost btn-sm">
              <ArrowLeft size={14} /> Team Sign In
            </Link>
            <a
              href="https://business.acesintelligence.xyz/?solution=AI+Lead+%26+CRM+System#contact"
              className="btn btn-primary btn-sm"
            >
              Build This for My Team <ArrowUpRight size={14} />
            </a>
          </div>
        </div>
      </header>

      <main className="demo-container demo-main">
        {/* Compact Intro + Live KPIs */}
        <section className="demo-intro">
          <div>
            <p className="kicker">
              <span className="kicker-muted">LIVE INTERACTIVE PREVIEW /</span> FICTIONAL SAMPLE DATA
            </p>
            <h1 className="demo-h1">
              See how ACES turns inquiries into <span className="serif">closed deals.</span>
            </h1>
            <p className="demo-sub">
              Click any deal to advance stages, generate tailored AI outreach, simulate a live
              website lead landing in the CRM, or clear today’s follow-up queue. Nothing here touches
              private company data.
            </p>
          </div>

          <div className="demo-kpis" aria-label="Live sandbox metrics">
            <div className="demo-kpi">
              <span className="demo-kpi-label">Active Pipeline</span>
              <strong className="mono">{formatMoney(metrics.activeValue)}</strong>
              <small>{metrics.openCount} open opportunities</small>
            </div>
            <div className="demo-kpi">
              <span className="demo-kpi-label">Closed Won</span>
              <strong className="mono" style={{ color: 'var(--ok)' }}>
                {formatMoney(metrics.wonValue)}
              </strong>
              <small>Updates live as you move deals</small>
            </div>
            <div className="demo-kpi">
              <span className="demo-kpi-label">Due Today</span>
              <strong className="mono">{metrics.dueTodayCount}</strong>
              <small>Morning follow-up actions</small>
            </div>
            <div className="demo-kpi">
              <span className="demo-kpi-label">Website Capture</span>
              <strong style={{ color: 'var(--blue)' }}>Automated</strong>
              <small>Webhook → P0 lead in &lt;1s</small>
            </div>
          </div>
        </section>

        {/* Tabs + Reset */}
        <div className="demo-toolbar">
          <div className="demo-tabs" role="tablist" aria-label="Demo workspace views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'board'}
              className={`demo-tab ${activeTab === 'board' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('board')}
            >
              <Kanban size={15} /> Pipeline Board
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'simulate'}
              className={`demo-tab ${activeTab === 'simulate' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('simulate')}
            >
              <Zap size={15} /> Simulate Inbound Lead
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'queue'}
              className={`demo-tab ${activeTab === 'queue' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('queue')}
            >
              <ListChecks size={15} /> Daily Follow-Ups ({metrics.dueTodayCount})
            </button>
          </div>

          <button type="button" className="btn btn-ghost btn-sm" onClick={handleResetDemo}>
            <RotateCcw size={13} /> Reset sample data
          </button>
        </div>

        {simBanner && (
          <div className="banner" style={{ marginBottom: 16 }}>
            <CheckCircle2 size={16} style={{ color: 'var(--ok)', flexShrink: 0 }} />
            <span>{simBanner}</span>
          </div>
        )}

        {/* TAB 1: Interactive Kanban + Inspector & AI Pitch Drafter */}
        {activeTab === 'board' && (
          <section className="demo-board-layout" aria-label="Interactive pipeline board">
            <div className="demo-kanban">
              {STAGES.map((stage) => {
                const colLeads = leads.filter((l) => l.stage === stage.id);
                const colSum = colLeads.reduce((s, l) => s + l.valueUsd, 0);
                return (
                  <div key={stage.id} className="demo-col">
                    <div className="demo-col-head">
                      <div>
                        <strong>{stage.label}</strong>
                        <span className="mono">{formatMoney(colSum)}</span>
                      </div>
                      <span className="pill">{colLeads.length}</span>
                    </div>

                    <div className="demo-col-list">
                      {colLeads.length === 0 ? (
                        <div className="demo-col-empty">No deals in {stage.short}</div>
                      ) : (
                        colLeads.map((lead) => (
                          <button
                            key={lead.id}
                            type="button"
                            className={`demo-deal-card ${selectedLead.id === lead.id ? 'is-selected' : ''}`}
                            onClick={() => setSelectedId(lead.id)}
                          >
                            <div className="demo-deal-top">
                              <span className={`pill ${lead.priority === 'P0' ? 'pill-blue' : ''}`}>
                                {lead.priority}
                              </span>
                              <span className="mono demo-deal-val">{formatMoney(lead.valueUsd)}</span>
                            </div>
                            <strong className="demo-deal-co">{lead.company}</strong>
                            <span className="demo-deal-focus">{lead.serviceFocus}</span>
                            <div className="demo-deal-foot">
                              <span>Owner: {lead.owner}</span>
                              <span className={lead.dueLabel === 'Due today' ? 'demo-due' : ''}>
                                {lead.dueLabel}
                              </span>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right Inspector + AI Outreach Panel */}
            <aside className="demo-inspector" aria-label="Selected deal inspector">
              <div className="demo-inspector-head">
                <div>
                  <span className="kicker">
                    {SERVICE_META[selectedLead.serviceLine].code} · {SERVICE_META[selectedLead.serviceLine].label}
                  </span>
                  <h2>{selectedLead.company}</h2>
                  <p className="demo-inspector-sub">
                    {selectedLead.contactName} ({selectedLead.contactRole}) ·{' '}
                    <span className="mono">{selectedLead.contactEmail}</span>
                  </p>
                </div>
                <span className="pill pill-blue mono">{formatMoney(selectedLead.valueUsd)}</span>
              </div>

              <div className="demo-stage-controls">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={stageIndex <= 0}
                  onClick={() => moveStage(selectedLead.id, -1)}
                >
                  <ArrowLeft size={13} /> Move Back
                </button>
                <span className="mono demo-stage-label">
                  Stage: {STAGES[stageIndex]?.label}
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={stageIndex >= STAGES.length - 1}
                  onClick={() => moveStage(selectedLead.id, 1)}
                >
                  Advance Stage <ArrowRight size={13} />
                </button>
              </div>

              <div className="demo-detail-box">
                <div>
                  <small>Source</small>
                  <strong className="mono">{selectedLead.source}</strong>
                </div>
                <div>
                  <small>Buying Signal</small>
                  <p>{selectedLead.buyingSignal}</p>
                </div>
                <div>
                  <small>Next Action ({selectedLead.owner})</small>
                  <p>{selectedLead.nextAction}</p>
                </div>
              </div>

              {/* Interactive AI Pitch Drafter Preview */}
              <div className="demo-ai-box">
                <div className="demo-ai-head">
                  <span className="kicker">
                    <Sparkles size={13} /> AI Outreach Draft
                  </span>
                  <div className="demo-tone-pills">
                    {(['founder', 'concise', 'technical'] as PitchTone[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={`demo-tone-btn ${pitchTone === t ? 'is-active' : ''}`}
                        onClick={() => setPitchTone(t)}
                      >
                        {t === 'founder' ? 'Founder' : t === 'concise' ? 'Concise' : 'Technical'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="demo-ai-subject">
                  <Mail size={13} /> <span>{pitch.subject}</span>
                </div>
                <pre className="demo-ai-body">{pitch.body}</pre>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyPitch}
                  style={{ width: '100%' }}
                >
                  {copiedPitch ? <Check size={14} /> : <Copy size={14} />}
                  {copiedPitch ? 'Copied sample draft' : 'Copy outreach draft'}
                </button>
              </div>
            </aside>
          </section>
        )}

        {/* TAB 2: Simulate Live Website → CRM Inbound Lead */}
        {activeTab === 'simulate' && (
          <section className="demo-sim-wrap" aria-label="Simulate inbound website lead">
            <div className="demo-sim-card">
              <p className="kicker">
                <Zap size={13} /> AUTOMATED WEBSITE → CRM WEBHOOK
              </p>
              <h2>Simulate a live website inquiry</h2>
              <p className="demo-sub" style={{ marginBottom: 20 }}>
                Submit a sample inquiry below to see how ACES Leads automatically classifies the
                service line, assigns an owner, marks it <strong className="mono">P0</strong>, and
                drops it straight into <strong>New Inbound</strong> with zero manual copy-pasting.
              </p>

              <form className="demo-sim-form" onSubmit={handleSimulateInbound}>
                <div className="demo-sim-row">
                  <div className="field">
                    <label htmlFor="sim-company">Company / Business Name</label>
                    <input
                      id="sim-company"
                      className="input"
                      placeholder="e.g. Northstar Health AI"
                      value={simCompany}
                      onChange={(e) => setSimCompany(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="sim-contact">Contact Name</label>
                    <input
                      id="sim-contact"
                      className="input"
                      placeholder="e.g. Alex Rivera"
                      value={simContact}
                      onChange={(e) => setSimContact(e.target.value)}
                    />
                  </div>
                </div>

                <div className="demo-sim-row">
                  <div className="field">
                    <label htmlFor="sim-email">Work Email</label>
                    <input
                      id="sim-email"
                      type="email"
                      className="input"
                      placeholder="alex@northstar.example"
                      value={simEmail}
                      onChange={(e) => setSimEmail(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="sim-service">Service Track</label>
                    <select
                      id="sim-service"
                      className="input"
                      value={simService}
                      onChange={(e) => setSimService(e.target.value as DemoServiceLine)}
                    >
                      <option value="ai_agents">AI Agents (agents.acesintelligence.xyz)</option>
                      <option value="business_systems">Business Systems (business.acesintelligence.xyz)</option>
                      <option value="model_evaluation">Model Evaluation (acesintelligence.xyz)</option>
                      <option value="annotation_data">Annotation &amp; Data (acesintelligence.xyz)</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="sim-brief">Short Inquiry Brief</label>
                  <textarea
                    id="sim-brief"
                    className="input"
                    rows={3}
                    placeholder="What workflow, evaluation pilot, or automation is this prospect looking for?"
                    value={simBrief}
                    onChange={(e) => setSimBrief(e.target.value)}
                  />
                </div>

                <button type="submit" className="btn btn-primary btn-lg">
                  <Plus size={16} /> Simulate Website Lead → Add to Pipeline
                </button>
              </form>
            </div>
          </section>
        )}

        {/* TAB 3: Daily Follow-Up Queue */}
        {activeTab === 'queue' && (
          <section className="demo-queue-card" aria-label="Daily follow-up queue">
            <div className="demo-queue-head">
              <div>
                <p className="kicker">MY WORK · MORNING QUEUE</p>
                <h2>Zero leads left without a dated next step</h2>
              </div>
              <span className="pill pill-blue mono">
                {leads.filter((l) => l.completed).length} / {leads.length} completed
              </span>
            </div>

            <div className="demo-queue-list">
              {leads.map((lead) => (
                <div
                  key={lead.id}
                  className={`demo-queue-row ${lead.completed ? 'is-done' : ''}`}
                >
                  <button
                    type="button"
                    className="demo-check-btn"
                    onClick={() => toggleTaskDone(lead.id)}
                    aria-label={`Mark ${lead.company} follow-up ${lead.completed ? 'incomplete' : 'complete'}`}
                  >
                    {lead.completed ? <Check size={14} /> : null}
                  </button>
                  <div className="demo-queue-body">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{lead.company}</strong>
                      <span className="pill">{SERVICE_META[lead.serviceLine].label}</span>
                      <span className={`pill ${lead.dueLabel === 'Due today' && !lead.completed ? 'pill-warn' : ''}`}>
                        {lead.completed ? 'Done' : lead.dueLabel}
                      </span>
                    </div>
                    <p>{lead.nextAction}</p>
                    <small>
                      Contact: {lead.contactName} · Owner: {lead.owner} · Value:{' '}
                      <span className="mono">{formatMoney(lead.valueUsd)}</span>
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setSelectedId(lead.id);
                      setActiveTab('board');
                    }}
                  >
                    Inspect <ArrowRight size={13} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Bottom CTA */}
        <section className="demo-cta-band">
          <div>
            <p className="kicker" style={{ color: '#9ab8ff' }}>
              ACES INTELLIGENCE · CUSTOM BUSINESS SYSTEMS
            </p>
            <h2>Want a custom AI Lead &amp; CRM System built for your team?</h2>
            <p>
              We deploy tailored lead capture, AI qualification, outreach drafting, and daily
              pipeline workspaces wired straight into your website, WhatsApp, Instagram, and email.
            </p>
          </div>
          <div className="demo-cta-actions">
            <a
              href="https://business.acesintelligence.xyz/?solution=AI+Lead+%26+CRM+System#contact"
              className="btn btn-primary btn-lg"
            >
              Request Custom Leads System <ArrowUpRight size={15} />
            </a>
            <Link href="/login" className="btn btn-secondary btn-lg">
              Back to Team Sign In
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
