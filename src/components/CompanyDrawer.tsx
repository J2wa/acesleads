'use client';

import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  Gauge,
  Mail,
  MailCheck,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import DealEmail from './DealEmail';
import DealCoachTool from './DealCoachTool';
import DeepResearchTool from './DeepResearchTool';
import LeadScorePanel from './LeadScorePanel';
import ReplyClassifierTool from './ReplyClassifierTool';
import SequenceTool from './SequenceTool';
import SourceEvidenceBox from './SourceEvidenceBox';
import {
  addDaysIsoDate,
  buildAcesMailComposeUrl,
  CHANNEL_LABEL_MAP,
  FIT_TIERS,
  formatCurrency,
  formatRelativeDate,
  formatShortDate,
  PIPELINE_STAGES,
  ROLE_LABELS,
  SERVICE_LINE_MAP,
  SERVICE_LINES,
  STAGE_LABEL_MAP,
} from '@/lib/constants';
import { appendContactFormToNotes, parseMultipleEmails } from '@/lib/contact-utils';
import ContactFinderPanel from './ContactFinderPanel';
import type {
  Company,
  CompanyContactSearchResult,
  CompanyDrawerToolTab,
  CompanyIntelProfile,
  CompanyOfferFitCheck,
  Contact,
  FitTier,
  FollowUpSequence,
  LeadDecisionScore,
  Opportunity,
  OpportunityStage,
  OutreachChannel,
  OutreachLog,
  ReplyClassificationResult,
  ServiceLine,
  TeamMember,
  TemplateServiceLine,
} from '@/lib/types';

interface CompanyDrawerProps {
  pilot?: {projects:boolean;partnerships:boolean;allDeals?:boolean};
  emailDealId?: string;
  company: Company | null;
  initialToolTab?: CompanyDrawerToolTab;
  onClose: () => void;
  currentUser: TeamMember;
  team: TeamMember[];
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  companyIntel?: CompanyIntelProfile | null;
  hasGeminiKey: boolean;
  onOpenFullProfile?: (companyId: string) => void;
  onSaveCompanyIntel?: (
    companyId: string,
    payload: {
      fit_check?: CompanyOfferFitCheck | null;
      lead_score?: LeadDecisionScore | null;
      deep_research?: {
        report: string;
        buying_signal_summary?: string;
        agent?: string;
        focus_prompt?: string;
      } | null;
      deal_coach_entry?: {
        prompt: string;
        response: string;
        model?: string;
        citations?: Array<{ title: string; url: string }>;
      };
      contact_search?: CompanyContactSearchResult | null;
      sequence?: FollowUpSequence | null;
      reply_analysis_entry?: {
        reply_excerpt: string;
        result: ReplyClassificationResult;
      };
      company_patch?: Partial<Company>;
    }
  ) => Promise<void>;
  onUpdateCompany: (id: string, patch: Partial<Company>) => Promise<void>;
  onDeleteCompany: (id: string) => Promise<void>;
  onCreateContact: (payload: Partial<Contact>) => Promise<Contact | void>;
  onUpdateContact?: (id: string, patch: Partial<Contact>) => Promise<Contact | void>;
  onDeleteContact: (id: string) => Promise<void>;
  onCreateOpportunity: (payload: Partial<Opportunity>) => Promise<void>;
  onUpdateOpportunity: (id: string, patch: Partial<Opportunity>) => Promise<void>;
  onUpdateOutreach?: (id: string, patch: Partial<OutreachLog>) => Promise<void>;
  onDeleteOutreach?: (id: string) => Promise<void>;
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

export default function CompanyDrawer({
  pilot,
  emailDealId,
  company,
  initialToolTab,
  onClose,
  currentUser,
  team,
  contacts,
  opportunities,
  outreachLogs,
  companyIntel,
  hasGeminiKey,
  onOpenFullProfile,
  onSaveCompanyIntel,
  onUpdateCompany,
  onDeleteCompany,
  onCreateContact,
  onUpdateContact,
  onDeleteContact,
  onCreateOpportunity,
  onUpdateOpportunity,
  onUpdateOutreach,
  onDeleteOutreach,
  onOpenComposer,
  onToast,
}: CompanyDrawerProps) {
  const [activeTool, setActiveTool] = useState<CompanyDrawerToolTab>(initialToolTab || 'scorer');
  const [buyingSignal, setBuyingSignal] = useState(company?.buying_signal || '');
  const [proposedPitch, setProposedPitch] = useState(company?.proposed_pitch || '');
  const [serviceFit, setServiceFit] = useState<ServiceLine[]>(company?.service_fit || []);
  const [fitTier, setFitTier] = useState<FitTier>(company?.fit_tier || 'medium');
  const [priority, setPriority] = useState<'' | 'P0' | 'P1' | 'P2'>(company?.priority || '');
  const [recentFunding, setRecentFunding] = useState(company?.recent_funding || '');
  const [fundingDate, setFundingDate] = useState(company?.funding_date || '');
  const [outreachWave, setOutreachWave] = useState(company?.outreach_wave || '');
  const [instagramUrl, setInstagramUrl] = useState(company?.instagram_url || '');
  const [facebookUrl, setFacebookUrl] = useState(company?.facebook_url || '');
  const [xUrl, setXUrl] = useState(company?.x_url || '');
  const [sourceUrl, setSourceUrl] = useState(company?.source_url || '');
  const [sourcePostTitle, setSourcePostTitle] = useState(company?.source_post_title || '');
  const [sourcePostExcerpt, setSourcePostExcerpt] = useState(company?.source_post_excerpt || '');
  const [sourcePostedAt, setSourcePostedAt] = useState(company?.source_posted_at || '');
  const [ownerId, setOwnerId] = useState(company?.owner_id || '');
  const [notes, setNotes] = useState(company?.notes || '');
  const [savingCompany, setSavingCompany] = useState(false);

  // Add Contact form
  const [showAddContact, setShowAddContact] = useState(false);
  const [ctName, setCtName] = useState('');
  const [ctRole, setCtRole] = useState('');
  const [ctEmail, setCtEmail] = useState('');
  const [ctLinkedin, setCtLinkedin] = useState('');
  const [ctWhatsapp, setCtWhatsapp] = useState('');
  const [ctPhone, setCtPhone] = useState('');
  const [ctContactForm, setCtContactForm] = useState('');
  const [ctChannel, setCtChannel] = useState<Contact['preferred_channel']>('email');
  const [ctErr, setCtErr] = useState('');

  // Add Opportunity form
  const [showAddOpp, setShowAddOpp] = useState(false);
  const [oppTitle, setOppTitle] = useState('');
  const [oppService, setOppService] = useState<ServiceLine>('annotation_data');
  const [oppValue, setOppValue] = useState('25000');
  const [oppNext, setOppNext] = useState('Send initial pitch & pilot proposal');
  const [oppNextDate, setOppNextDate] = useState(addDaysIsoDate(2));
  const [oppErr, setOppErr] = useState('');

  const teamMap = useMemo(() => new Map(team.map((m) => [m.id, m])), [team]);

  if (!company) return null;

  const canAssign = currentUser.role === 'admin' || currentUser.role === 'manager';
  const canEditCompany = canAssign || !company.owner_id || company.owner_id === currentUser.id;
  const companyContacts = contacts.filter((c) => c.company_id === company.id);
  const companyOpps = opportunities.filter((o) => o.company_id === company.id);
  const pendingApprovalOpps = companyOpps.filter(
    (o) => o.stage === 'new' && (canAssign || o.owner_id === currentUser.id)
  );
  const companyLogs = outreachLogs
    .filter((l) => l.company_id === company.id)
    .sort((a, b) => b.sent_at.localeCompare(a.sent_at));
  const latestLog = companyLogs[0];
  const owner = company.owner_id ? teamMap.get(company.owner_id) : null;

  async function saveCompanyEdits() {
    if (!company) return;
    setSavingCompany(true);
    try {
      await onUpdateCompany(company.id, {
        buying_signal: buyingSignal,
        proposed_pitch: proposedPitch,
        service_fit: serviceFit,
        fit_tier: fitTier,
        priority,
        recent_funding: recentFunding.trim(),
        funding_date: fundingDate.trim(),
        outreach_wave: outreachWave.trim(),
        instagram_url: instagramUrl.trim(),
        facebook_url: facebookUrl.trim(),
        x_url: xUrl.trim(),
        source_url: sourceUrl.trim(),
        source_post_title: sourcePostTitle.trim(),
        source_post_excerpt: sourcePostExcerpt.trim(),
        source_posted_at: sourcePostedAt.trim(),
        ...(canAssign ? { owner_id: ownerId || null } : {}),
        notes,
      });
    } finally {
      setSavingCompany(false);
    }
  }

  async function handleAddContact(e: React.FormEvent) {
    e.preventDefault();
    if (!company || !ctName.trim()) return;
    setCtErr('');
    try {
      const parsedEmails = parseMultipleEmails(ctEmail);
      const primaryEmail = parsedEmails[0] || ctEmail.trim();
      const extraEmails = parsedEmails.slice(1);

      await onCreateContact({
        company_id: company.id,
        full_name: ctName.trim(),
        role: ctRole.trim(),
        email: primaryEmail,
        linkedin_url: ctLinkedin.trim(),
        whatsapp: ctWhatsapp.trim(),
        phone: ctPhone.trim(),
        preferred_channel: ctChannel,
        is_primary: companyContacts.length === 0,
      });

      // Save any additional comma-separated emails as separate searchable contacts on the same company
      const existingEmails = new Set(
        companyContacts.map((c) => (c.email || '').trim().toLowerCase()).filter(Boolean)
      );
      if (primaryEmail) existingEmails.add(primaryEmail.toLowerCase());

      for (const extraEmail of extraEmails) {
        if (existingEmails.has(extraEmail)) continue;
        await onCreateContact({
          company_id: company.id,
          full_name: `${ctName.trim()} (Alt Email)`,
          role: ctRole.trim() || 'Additional Email',
          email: extraEmail,
          preferred_channel: 'email',
          is_primary: false,
          notes: `Additional email added with ${ctName.trim()}.`,
        });
        existingEmails.add(extraEmail);
      }

      if (ctContactForm.trim()) {
        const nextNotes = appendContactFormToNotes(
          company.notes || notes || '',
          ctContactForm.trim(),
          ctRole.trim() || 'Contact Form'
        );
        if (nextNotes !== (company.notes || '')) {
          await onUpdateCompany(company.id, { notes: nextNotes });
          setNotes(nextNotes);
        }
      }

      setCtName('');
      setCtRole('');
      setCtEmail('');
      setCtLinkedin('');
      setCtWhatsapp('');
      setCtPhone('');
      setCtContactForm('');
      setShowAddContact(false);
    } catch (err) {
      setCtErr(err instanceof Error ? err.message : 'Failed to add contact.');
    }
  }

  async function handleAddOpp(e: React.FormEvent) {
    e.preventDefault();
    if (!company || !oppTitle.trim()) return;
    setOppErr('');
    try {
      await onCreateOpportunity({
        company_id: company.id,
        title: oppTitle.trim(),
        owner_id: company.owner_id || currentUser.id,
        stage: 'new',
        service_line: oppService,
        estimated_value: Number(oppValue || 0),
        next_action: oppNext.trim(),
        next_action_date: oppNextDate,
        source: company.source,
      });
      setOppTitle('');
      setShowAddOpp(false);
    } catch (err) {
      setOppErr(err instanceof Error ? err.message : 'Failed to add opportunity.');
    }
  }

  return (
    <div
      className="overlay overlay-drawer"
      onMouseDown={(e) => {
        if (e.target !== e.currentTarget) return;
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
          return;
        }
        onClose();
      }}
    >
      <aside className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="kicker">COMPANY RECORD</span>
              <span className="pill pill-blue">{company.source}</span>
              <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Found {company.date_found}
              </span>
            </div>
            <h2 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--ink)' }}>{company.name}</h2>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 13, color: 'var(--muted)' }}>
              {company.priority && (
                <span className={`pill mono ${company.priority === 'P0' ? 'pill-danger' : company.priority === 'P1' ? 'pill-blue' : ''}`}>
                  {company.priority}
                </span>
              )}
              {company.outreach_wave && (
                <span className="pill">{company.outreach_wave}</span>
              )}
              {company.website && (
                <a
                  href={company.website}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--blue)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  {company.domain || company.website} <ExternalLink size={12} />
                </a>
              )}
              {company.instagram_url && (
                <a
                  href={company.instagram_url}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11.5 }}
                >
                  Instagram ↗
                </a>
              )}
              {company.facebook_url && (
                <a
                  href={company.facebook_url}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11.5 }}
                >
                  Facebook ↗
                </a>
              )}
              {company.x_url && (
                <a
                  href={company.x_url}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11.5 }}
                >
                  X ↗
                </a>
              )}
              {company.industry && <span>{company.industry}</span>}
              {company.region && <span>{company.region}</span>}
              {company.recent_funding && (
                <span className="mono" style={{ fontSize: 12, color: 'var(--ok)', fontWeight: 600 }}>
                  {company.recent_funding}
                  {company.funding_date ? ` · ${company.funding_date}` : ''}
                </span>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {onOpenFullProfile && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onClose();
                  onOpenFullProfile(company.id);
                }}
                title="Open full Company Research Profile page with all saved tool intel & PDF export"
              >
                <FileSearch size={13} /> Full Profile &amp; PDF
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onOpenComposer(company.id, companyOpps[0]?.id)}
            >
              <Send size={13} />{' '}
              {companyIntel?.outreach_draft ? 'Resume Saved Draft' : 'Draft with Gemini'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {/* Saved Research Intel Summary Strip */}
          {companyIntel &&
            (companyIntel.fit_check ||
              companyIntel.lead_score ||
              companyIntel.deep_research ||
              (companyIntel.deal_coach_notes && companyIntel.deal_coach_notes.length > 0) ||
              companyIntel.sequence ||
              companyIntel.outreach_draft) && (
              <div
                className="banner"
                style={{
                  background: 'var(--blue-tint)',
                  borderColor: 'var(--line-2)',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
                  <strong style={{ color: 'var(--ink)' }}>Saved Intel:</strong>
                  {companyIntel.outreach_draft && (
                    <button
                      type="button"
                      className="pill pill-blue"
                      style={{ fontSize: 11, border: 0, cursor: 'pointer' }}
                      onClick={() => onOpenComposer(company.id, companyOpps[0]?.id)}
                      title={`Resume unsent draft: "${companyIntel.outreach_draft.subject || 'Untitled draft'}"`}
                    >
                      Unsent Draft · {formatShortDate(companyIntel.outreach_draft.saved_at)} ↗
                    </button>
                  )}
                  {companyIntel.fit_check && (
                    <span
                      className={`pill ${
                        companyIntel.fit_check.data.verdict === 'approach'
                          ? 'pill-ok'
                          : companyIntel.fit_check.data.verdict === 'skip'
                            ? 'pill-danger'
                            : 'pill-warn'
                      }`}
                      style={{ fontSize: 11 }}
                    >
                      Fit Check ({companyIntel.fit_check.data.verdict.toUpperCase()}) ·{' '}
                      {formatShortDate(companyIntel.fit_check.saved_at)}
                    </span>
                  )}
                  {companyIntel.lead_score && (
                    <span className="pill pill-blue" style={{ fontSize: 11 }}>
                      Score {companyIntel.lead_score.data.outreach_readiness.normalized_score}/100 ·{' '}
                      {formatShortDate(companyIntel.lead_score.saved_at)}
                    </span>
                  )}
                  {companyIntel.deep_research && (
                    <span className="pill pill-ok" style={{ fontSize: 11 }}>
                      Dossier · {formatShortDate(companyIntel.deep_research.saved_at)}
                    </span>
                  )}
                  {companyIntel.deal_coach_notes && companyIntel.deal_coach_notes.length > 0 && (
                    <span className="pill" style={{ fontSize: 11 }}>
                      {companyIntel.deal_coach_notes.length} Coach Note(s)
                    </span>
                  )}
                  {companyIntel.sequence && (
                    <span className="pill" style={{ fontSize: 11 }}>
                      4-Touch Sequence · {formatShortDate(companyIntel.sequence.saved_at)}
                    </span>
                  )}
                </div>
                {onOpenFullProfile && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      onClose();
                      onOpenFullProfile(company.id);
                    }}
                  >
                    Open Full Profile &amp; PDF ↗
                  </button>
                )}
              </div>
            )}
          {/* Coordination Banner — Prevents double outreach */}
          <div className={`banner ${latestLog ? 'banner-ok' : ''}`}>
            <MessageSquare size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div style={{ fontSize: 13 }}>
              <div>
                <strong>Account Owner:</strong> {owner?.full_name || 'Unassigned'}
              </div>
              <div>
                <strong>Latest Interaction:</strong>{' '}
                {latestLog ? (
                  <>
                    {CHANNEL_LABEL_MAP[latestLog.channel]} ({formatRelativeDate(latestLog.sent_at)}) by{' '}
                    <strong>{teamMap.get(latestLog.logged_by || '')?.full_name || 'Team'}</strong> —{' '}
                    {latestLog.pitch_summary}
                    {latestLog.outcome ? ` · Agreed: ${latestLog.outcome}` : ''}
                  </>
                ) : (
                  'No outreach logged yet. Coordinate with owner before reaching out.'
                )}
              </div>
            </div>
          </div>

          {/* Scraped Source Post & Pipeline Approval Review */}
          {(company.source_url ||
            company.source_post_title ||
            company.source_post_excerpt ||
            company.source_posted_at ||
            pendingApprovalOpps.length > 0) && (
            <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <span className="kicker">SCRAPED SOURCE &amp; POST REVIEW</span>
                  <h3 className="card-title" style={{ marginTop: 2 }}>
                    Where This Lead Came From
                  </h3>
                </div>
                {pendingApprovalOpps.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={async () => {
                      for (const opp of pendingApprovalOpps) {
                        await onUpdateOpportunity(opp.id, { stage: 'qualified' });
                      }
                    }}
                  >
                    <CheckCircle2 size={13} /> Approve in Pipeline → Qualified
                  </button>
                )}
              </div>

              <SourceEvidenceBox
                sourceUrl={company.source_url || company.website}
                postTitle={company.source_post_title}
                postExcerpt={company.source_post_excerpt || company.buying_signal}
                postedAt={company.source_posted_at}
                dateFound={company.date_found}
              />
            </section>
          )}

          {/* ACES AI & Sales Tools Dock */}
          <section className="card card-pad decision-panel">
            <div className="tools-dock-bar">
              <span className="tools-dock-label mono">
                <Wrench size={12} /> TOOLS
              </span>
              <div className="tools-dock-tabs" role="tablist" aria-label="Company AI and sales tools">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTool === 'scorer'}
                  className={`tool-tab ${activeTool === 'scorer' ? 'active' : ''}`}
                  onClick={() => setActiveTool('scorer')}
                >
                  <Gauge size={12} /> Lead Scorer
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTool === 'coach'}
                  className={`tool-tab ${activeTool === 'coach' ? 'active' : ''}`}
                  onClick={() => setActiveTool('coach')}
                >
                  <MessageSquare size={12} /> Deal Coach
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTool === 'research'}
                  className={`tool-tab ${activeTool === 'research' ? 'active' : ''}`}
                  onClick={() => setActiveTool('research')}
                >
                  <FileSearch size={12} /> Deep Research
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTool === 'reply'}
                  className={`tool-tab ${activeTool === 'reply' ? 'active' : ''}`}
                  onClick={() => setActiveTool('reply')}
                >
                  <MailCheck size={12} /> Reply Classifier
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTool === 'sequence'}
                  className={`tool-tab ${activeTool === 'sequence' ? 'active' : ''}`}
                  onClick={() => setActiveTool('sequence')}
                >
                  <CalendarClock size={12} /> Sequence
                </button>
              </div>
            </div>

            {activeTool === 'scorer' && (
              <LeadScorePanel
                companyId={company.id}
                companyName={company.name}
                hasGeminiKey={hasGeminiKey}
                canEditCompany={canEditCompany}
                currentPriority={priority}
                currentFitTier={fitTier}
                currentServiceFit={serviceFit}
                savedIntel={companyIntel?.lead_score}
                onSaveIntel={
                  onSaveCompanyIntel
                    ? async (score) => {
                        await onSaveCompanyIntel(company.id, { lead_score: score });
                        onToast?.(`Saved Lead Score to ${company.name}'s profile.`);
                      }
                    : undefined
                }
                onApplyRecommendation={async (patch, saveImmediately) => {
                  setPriority(patch.priority);
                  setFitTier(patch.fit_tier);
                  setServiceFit(patch.service_fit);
                  if (saveImmediately) {
                    await onUpdateCompany(company.id, {
                      priority: patch.priority,
                      fit_tier: patch.fit_tier,
                      service_fit: patch.service_fit,
                    });
                  } else {
                    onToast?.(
                      'Applied Gemini Decision 1 scores to form — click Save Changes to persist.'
                    );
                  }
                }}
                onToast={onToast}
              />
            )}

            {activeTool === 'coach' && (
              <DealCoachTool
                companyId={company.id}
                companyName={company.name}
                hasGeminiKey={hasGeminiKey}
                onSaveNote={
                  onSaveCompanyIntel
                    ? async (entry) => {
                        await onSaveCompanyIntel(company.id, { deal_coach_entry: entry });
                        onToast?.(`Saved Deal Coach note to ${company.name}'s profile.`);
                      }
                    : undefined
                }
              />
            )}

            {activeTool === 'research' && (
              <DeepResearchTool
                companyId={company.id}
                companyName={company.name}
                hasGeminiKey={hasGeminiKey}
                canEditCompany={canEditCompany}
                savedDossier={companyIntel?.deep_research}
                onSaveDossier={async ({
                  notesAppend,
                  buyingSignal: nextSignal,
                  report,
                  agent,
                  focusPrompt,
                }) => {
                  const updatedNotes = `${notes || ''}${notesAppend}`.trim();
                  setNotes(updatedNotes);
                  if (nextSignal) setBuyingSignal(nextSignal);
                  if (onSaveCompanyIntel) {
                    await onSaveCompanyIntel(company.id, {
                      deep_research: {
                        report,
                        buying_signal_summary: nextSignal,
                        agent,
                        focus_prompt: focusPrompt,
                      },
                      company_patch: {
                        notes: updatedNotes,
                        ...(nextSignal ? { buying_signal: nextSignal } : {}),
                      },
                    });
                  } else {
                    await onUpdateCompany(company.id, {
                      notes: updatedNotes,
                      ...(nextSignal ? { buying_signal: nextSignal } : {}),
                    });
                  }
                }}
                onToast={onToast}
              />
            )}

            {activeTool === 'reply' && (
              <ReplyClassifierTool
                companies={[company]}
                contacts={companyContacts}
                opportunities={companyOpps}
                outreachLogs={companyLogs}
                fixedCompanyId={company.id}
                hasGeminiKey={hasGeminiKey}
                onSaveAnalysis={
                  onSaveCompanyIntel
                    ? async ({ companyId: cid, replyExcerpt, result }) => {
                        await onSaveCompanyIntel(cid, {
                          reply_analysis_entry: { reply_excerpt: replyExcerpt, result },
                        });
                      }
                    : undefined
                }
                onApplyClassification={async ({
                  latestOutreachLogId,
                  opportunityId,
                  replyStatus,
                  recommendedStage,
                  nextAction,
                  nextActionDate,
                  outcome,
                }) => {
                  if (latestOutreachLogId && onUpdateOutreach) {
                    await onUpdateOutreach(latestOutreachLogId, {
                      reply_status: replyStatus,
                      replied: replyStatus !== 'no_response' && replyStatus !== 'awaiting',
                      outcome,
                    });
                  }
                  if (opportunityId) {
                    await onUpdateOpportunity(opportunityId, {
                      stage: recommendedStage,
                      next_action: nextAction,
                      next_action_date: nextActionDate,
                    });
                  }
                  onToast?.('Updated outreach reply status & opportunity stage.');
                }}
                onOpenComposerWithDraft={(cid, oid, draft) => onOpenComposer(cid, oid, draft)}
                onToast={onToast}
              />
            )}

            {activeTool === 'sequence' && (
              <SequenceTool
                companyId={company.id}
                companyName={company.name}
                primaryEmail={
                  (companyContacts.find((c) => c.is_primary) || companyContacts[0])?.email || ''
                }
                defaultServiceLine={serviceFit[0] || company.service_fit[0] || 'annotation_data'}
                opportunity={companyOpps[0]}
                hasGeminiKey={hasGeminiKey}
                savedSequence={companyIntel?.sequence}
                onSaveSequence={
                  onSaveCompanyIntel
                    ? async (seq) => {
                        await onSaveCompanyIntel(company.id, { sequence: seq });
                      }
                    : undefined
                }
                onScheduleNextTouch={async (oppId, patch) => {
                  await onUpdateOpportunity(oppId, patch);
                }}
                onToast={onToast}
              />
            )}
          </section>

          {/* Qualification & Service Fit */}
          <section className="card card-pad">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
              }}
            >
              <h3 className="card-title">Qualification &amp; ACES Service Fit</h3>
              {canEditCompany && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={savingCompany}
                  onClick={saveCompanyEdits}
                >
                  {savingCompany ? 'Saving…' : 'Save Changes'}
                </button>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="chip-group">
                {SERVICE_LINES.map((sl) => (
                  <button
                    key={sl.id}
                    type="button"
                    disabled={!canEditCompany}
                    className={`chip-toggle ${serviceFit.includes(sl.id) ? 'selected' : ''}`}
                    onClick={() =>
                      setServiceFit((prev) =>
                        prev.includes(sl.id) ? prev.filter((x) => x !== sl.id) : [...prev, sl.id]
                      )
                    }
                  >
                    <span className="mono">{sl.code}</span> {sl.shortLabel}
                  </button>
                ))}
              </div>

              <div className="form-grid-3">
                <div className="field">
                  <label>Priority</label>
                  <select
                    className="select"
                    disabled={!canEditCompany}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as '' | 'P0' | 'P1' | 'P2')}
                  >
                    <option value="">None</option>
                    <option value="P0">P0 (Top Priority)</option>
                    <option value="P1">P1 (Standard)</option>
                    <option value="P2">P2 (Exploratory)</option>
                  </select>
                </div>
                <div className="field">
                  <label>Fit Tier</label>
                  <select
                    className="select"
                    disabled={!canEditCompany}
                    value={fitTier}
                    onChange={(e) => setFitTier(e.target.value as FitTier)}
                  >
                    {FIT_TIERS.map((ft) => (
                      <option key={ft.id} value={ft.id}>
                        {ft.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Owner</label>
                  <select
                    className="select"
                    disabled={!canAssign}
                    value={ownerId}
                    onChange={(e) => setOwnerId(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {team
                      .filter((m) => m.active)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.full_name} ({ROLE_LABELS[m.role]})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="form-grid-3">
                <div className="field">
                  <label>Recent Funding</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="e.g. $20M Seed"
                    value={recentFunding}
                    onChange={(e) => setRecentFunding(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Funding Date</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="e.g. Nov 25 2026"
                    value={fundingDate}
                    onChange={(e) => setFundingDate(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Outreach Wave</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="e.g. Week 1 (Dec 2-6)"
                    value={outreachWave}
                    onChange={(e) => setOutreachWave(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-grid">
                <div className="field">
                  <label>Instagram URL</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="https://www.instagram.com/..."
                    value={instagramUrl}
                    onChange={(e) => setInstagramUrl(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Facebook URL</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="https://www.facebook.com/..."
                    value={facebookUrl}
                    onChange={(e) => setFacebookUrl(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>X (Twitter) URL</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="https://x.com/..."
                    value={xUrl}
                    onChange={(e) => setXUrl(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-grid">
                <div className="field col-span-2">
                  <label>Exact Source Post / Page URL</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="https://company.com/careers/crm-developer or social post URL"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Source Post / Page Title</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="e.g. Hiring: CRM Developer"
                    value={sourcePostTitle}
                    onChange={(e) => setSourcePostTitle(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>When Was It Posted?</label>
                  <input
                    className="input"
                    disabled={!canEditCompany}
                    placeholder="YYYY-MM-DD or e.g. Nov 28, 2026"
                    value={sourcePostedAt}
                    onChange={(e) => setSourcePostedAt(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label>Exact Post / Listing Excerpt</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 60 }}
                  disabled={!canEditCompany}
                  placeholder="Exact quote or details scraped from the post/page..."
                  value={sourcePostExcerpt}
                  onChange={(e) => setSourcePostExcerpt(e.target.value)}
                />
              </div>

              <div className="field">
                <label>Buying Signal / Annotation Need</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 64 }}
                  disabled={!canEditCompany}
                  value={buyingSignal}
                  onChange={(e) => setBuyingSignal(e.target.value)}
                />
              </div>

              <div className="field">
                <label>Proposed ACES Pitch</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 64 }}
                  disabled={!canEditCompany}
                  value={proposedPitch}
                  onChange={(e) => setProposedPitch(e.target.value)}
                />
              </div>

              <div className="field">
                <label>Internal Notes</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 56 }}
                  disabled={!canEditCompany}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
          </section>

          {/* Decision-Makers & Contacts */}
          <section className="card">
            <div className="card-head">
              <h3 className="card-title">Decision-Makers &amp; Contacts ({companyContacts.length})</h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowAddContact((v) => !v)}
              >
                <UserPlus size={13} /> Add Contact
              </button>
            </div>

            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
              <ContactFinderPanel
                key={company.id}
                company={company}
                companyContacts={companyContacts}
                hasGeminiKey={hasGeminiKey}
                onCreateContact={onCreateContact}
                onUpdateContact={onUpdateContact}
                onUpdateCompany={onUpdateCompany}
                onToast={onToast}
              />
            </div>

            {showAddContact && (
              <form
                onSubmit={handleAddContact}
                style={{
                  padding: 14,
                  background: 'var(--blue-tint)',
                  borderBottom: '1px solid var(--line)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                {ctErr && <div className="banner banner-danger">{ctErr}</div>}
                <div className="form-grid">
                  <input
                    className="input"
                    required
                    placeholder="Full name *"
                    value={ctName}
                    onChange={(e) => setCtName(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Role / Title"
                    value={ctRole}
                    onChange={(e) => setCtRole(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Work email(s) — comma-separated for multiple"
                    value={ctEmail}
                    onChange={(e) => setCtEmail(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="LinkedIn URL"
                    value={ctLinkedin}
                    onChange={(e) => setCtLinkedin(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="WhatsApp"
                    value={ctWhatsapp}
                    onChange={(e) => setCtWhatsapp(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Phone number"
                    value={ctPhone}
                    onChange={(e) => setCtPhone(e.target.value)}
                  />
                  <input
                    className="input"
                    placeholder="Contact Form / Vendor Portal URL"
                    value={ctContactForm}
                    onChange={(e) => setCtContactForm(e.target.value)}
                  />
                  <select
                    className="select"
                    value={ctChannel}
                    onChange={(e) =>
                      setCtChannel(e.target.value as Contact['preferred_channel'])
                    }
                  >
                    <option value="email">Prefers: Email</option>
                    <option value="linkedin">Prefers: LinkedIn</option>
                    <option value="whatsapp">Prefers: WhatsApp</option>
                    <option value="call">Prefers: Call</option>
                    <option value="vendor_application">Vendor Portal</option>
                  </select>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowAddContact(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm">
                    Save Contact
                  </button>
                </div>
              </form>
            )}

            {companyContacts.length === 0 ? (
              <div style={{ padding: 16, fontSize: 13, color: 'var(--muted)' }}>
                <strong style={{ color: 'var(--ink)', display: 'block', marginBottom: 3 }}>
                  No decision-makers added yet
                </strong>
                Click <strong>Add Contact</strong> above to record key people (Founder, CTO, Head of
                ML/Data) with their work email, LinkedIn, or WhatsApp so teammates know who to reach
                out to and can coordinate before contacting.
              </div>
            ) : (
              <div>
                {companyContacts.map((ct) => (
                  <div
                    key={ct.id}
                    style={{
                      padding: '12px 16px',
                      borderBottom: '1px solid var(--line)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      alignItems: 'flex-start',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: 'var(--ink)' }}>
                        {ct.full_name}{' '}
                        {ct.role && (
                          <span style={{ fontWeight: 500, color: 'var(--muted)' }}>· {ct.role}</span>
                        )}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 10,
                          fontSize: 12.5,
                          marginTop: 4,
                        }}
                      >
                        {ct.email && (
                          <a
                            href={buildAcesMailComposeUrl({ to: ct.email })}
                            target="_blank"
                            rel="noreferrer"
                            className="mono"
                            style={{ color: 'var(--blue)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <Mail size={12} /> {ct.email}
                          </a>
                        )}
                        {ct.linkedin_url && (
                          <a
                            href={ct.linkedin_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: 'var(--blue)' }}
                          >
                            LinkedIn ↗
                          </a>
                        )}
                        {ct.whatsapp && <span className="mono">WhatsApp: {ct.whatsapp}</span>}
                        <span className="pill" style={{ fontSize: 10.5 }}>
                          Prefers {CHANNEL_LABEL_MAP[ct.preferred_channel]}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      title="Remove contact"
                      onClick={() => onDeleteContact(ct.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Opportunities (Multiple per Company) */}
          <section className="card">
            <div className="card-head">
              <h3 className="card-title">Opportunities ({companyOpps.length})</h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowAddOpp((v) => !v)}
              >
                <Plus size={13} /> Add Opportunity
              </button>
            </div>

            {showAddOpp && (
              <form
                onSubmit={handleAddOpp}
                style={{
                  padding: 14,
                  background: 'var(--blue-tint)',
                  borderBottom: '1px solid var(--line)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                {oppErr && <div className="banner banner-danger">{oppErr}</div>}
                <div className="form-grid">
                  <input
                    className="input col-span-2"
                    required
                    placeholder="Opportunity title (e.g. Q2 VLM Eval Pilot)"
                    value={oppTitle}
                    onChange={(e) => setOppTitle(e.target.value)}
                  />
                  <select
                    className="select"
                    value={oppService}
                    onChange={(e) => setOppService(e.target.value as ServiceLine)}
                  >
                    {SERVICE_LINES.map((sl) => (
                      <option key={sl.id} value={sl.id}>
                        {sl.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    className="input"
                    placeholder="Est. Value (USD)"
                    value={oppValue}
                    onChange={(e) => setOppValue(e.target.value)}
                  />
                  <input
                    className="input"
                    required
                    placeholder="Next action *"
                    value={oppNext}
                    onChange={(e) => setOppNext(e.target.value)}
                  />
                  <input
                    type="date"
                    className="input"
                    required
                    value={oppNextDate}
                    onChange={(e) => setOppNextDate(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowAddOpp(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm">
                    Create Opportunity
                  </button>
                </div>
              </form>
            )}

            {companyOpps.length === 0 ? (
              <div style={{ padding: 16, fontSize: 13, color: 'var(--muted)' }}>
                <strong style={{ color: 'var(--ink)', display: 'block', marginBottom: 3 }}>
                  No opportunities tracked yet
                </strong>
                Click <strong>Add Opportunity</strong> above to open a project in the pipeline. One
                company can have multiple opportunities (e.g., an Annotation Pilot + a Model Eval
                contract) with separate owners, values, and dated next actions.
              </div>
            ) : (
              <div>
                {companyOpps.map((o) => {
                  const canEditOpp = canAssign || o.owner_id === currentUser.id;
                  const details = (
                    <div
                      key={o.id}
                      style={{
                        padding: '12px 16px',
                        borderBottom: '1px solid var(--line)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, color: 'var(--ink)' }}>{o.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                          {SERVICE_LINE_MAP[o.service_line]?.shortLabel} ·{' '}
                          <span className="mono">{formatCurrency(o.estimated_value)}</span> · Owner:{' '}
                          {teamMap.get(o.owner_id || '')?.full_name || 'Unassigned'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--ink-2)', marginTop: 3 }}>
                          Next: {o.next_action || 'Missing next action'} (
                          {formatShortDate(o.next_action_date)})
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                        {canAssign && (
                          <select
                            aria-label={`Assign owner for ${o.title}`}
                            className="select"
                            style={{ padding: '5px 8px', fontSize: 12, width: 175 }}
                            value={o.owner_id || ''}
                            onChange={(e) =>
                              onUpdateOpportunity(o.id, { owner_id: e.target.value || null })
                            }
                          >
                            <option value="">Unassigned</option>
                            {team
                              .filter((m) => m.active)
                              .map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.full_name} ({ROLE_LABELS[m.role]})
                                </option>
                              ))}
                          </select>
                        )}
                        {canEditOpp ? (
                          <select
                            className="select"
                            style={{ padding: '5px 8px', fontSize: 12, width: 145 }}
                            value={o.stage}
                            onChange={(e) =>
                              onUpdateOpportunity(o.id, {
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
                          <span className="pill">{STAGE_LABEL_MAP[o.stage]}</span>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onOpenComposer(company.id, o.id)}
                        >
                          <Send size={13} />
                        </button>
                      </div>
                    </div>
                  );
                  const projects = Boolean(pilot?.projects && (pilot.allDeals || o.id === '00000000-0000-4000-8000-000000000301'));
                  const showEmail = emailDealId === o.id || Boolean(pilot?.allDeals && pilot.partnerships);
                  return showEmail || projects ? (
                    <DealEmail projects={projects} email={showEmail} partnerships={!!pilot?.partnerships} key={currentUser.id + ':' + o.id} dealId={o.id} title={o.title}>{details}</DealEmail>
                  ) : details;
                })}
              </div>
            )}
          </section>

          {/* Company Outreach History */}
          <section className="card">
            <div className="card-head">
              <h3 className="card-title">Outreach Timeline ({companyLogs.length})</h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onOpenComposer(company.id, companyOpps[0]?.id)}
              >
                <Plus size={13} /> Log Outreach
              </button>
            </div>
            <div className="card-pad">
              {companyLogs.length === 0 ? (
                <div style={{ color: 'var(--muted)', fontSize: 13 }}>
                  No outreach interactions logged for this company yet.
                </div>
              ) : (
                <div className="timeline">
                  {companyLogs.map((log) => (
                    <div key={log.id} className="timeline-item">
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span className="pill pill-blue">{CHANNEL_LABEL_MAP[log.channel]}</span>
                          {log.is_external && (
                            <span className="pill pill-warn">
                              External{log.external_source ? ` · ${log.external_source}` : ''}
                            </span>
                          )}
                          <strong style={{ fontSize: 13 }}>
                            {teamMap.get(log.logged_by || '')?.full_name || 'ACES Team'}
                          </strong>
                          {log.sent_from_email && (
                            <span className="pill mono" style={{ fontSize: 11 }}>
                              From: {log.sent_from_email}
                            </span>
                          )}
                          {log.replied && <span className="pill pill-ok">Replied</span>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                            {formatShortDate(log.sent_at)}
                          </span>
                          {onDeleteOutreach &&
                            (canAssign || !log.logged_by || log.logged_by === currentUser.id) && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '2px 6px', minHeight: 22, color: 'var(--danger)' }}
                                title="Delete this outreach log"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `Delete this ${CHANNEL_LABEL_MAP[log.channel]} outreach log for ${company.name}?`
                                    )
                                  ) {
                                    void onDeleteOutreach(log.id);
                                  }
                                }}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                        </div>
                      </div>
                      {log.subject && (
                        <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)' }}>
                          {log.subject}
                        </div>
                      )}
                      <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>{log.pitch_summary}</div>
                      {log.outcome && (
                        <div style={{ fontSize: 12.5, color: 'var(--ok)', fontWeight: 600 }}>
                          Outcome / Agreed: {log.outcome}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        {canEditCompany && (
          <div className="drawer-foot" style={{ justifyContent: 'space-between' }}>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                if (window.confirm(`Delete ${company.name} and all linked records?`)) {
                  onDeleteCompany(company.id);
                  onClose();
                }
              }}
            >
              <Trash2 size={13} /> Delete Company
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Done
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
