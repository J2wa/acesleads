'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Award,
  BarChart3,
  Briefcase,
  Building2,
  CheckSquare,
  FileSearch,
  FileText,
  FolderKanban,
  Handshake,
  Inbox,
  Kanban,
  LogOut,
  Mail,
  Menu,
  Radar,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  ACTIVE_STAGES,
  addDaysIsoDate,
  isDueToday,
  isOverdue,
  ROLE_LABELS,
} from '@/lib/constants';
import {
  findMatchingPartnerForCompany,
  getCompanyWorkflowInfo,
  isOutreachFailedOrArchived,
  isPartnerPastOrArchived,
} from '@/lib/workflow';
import type {
  AcesCompanyProfile,
  Company,
  CompanyDrawerToolTab,
  CompanyIntelProfile,
  Contact,
  EmployeeAvailability,
  EmployeeDrawerTab,
  EmployeeRecord,
  InboundEmail,
  Opportunity,
  PartnerRecord,
  ResumeProject,
  Role,
  SavedOutreachDraftIntel,
  TemplateServiceLine,
  WorkspacePayload,
} from '@/lib/types';
import AcesLoader, { InteractiveAcesLogo } from './AcesLoader';
import AcesProfileView from './AcesProfileView';
import CommandPalette from './CommandPalette';
import CompaniesView from './CompaniesView';
import CompanyDrawer from './CompanyDrawer';
import CompanyProfileView from './CompanyProfileView';
import ContactsView from './ContactsView';
import DashboardView from './DashboardView';
import DiscoveryView from './DiscoveryView';
import EmployeeDrawer from './EmployeeDrawer';
import EmployeesView from './EmployeesView';
import InboxView from './InboxView';
import MyProjectResumesView from './MyProjectResumesView';
import MyWorkView from './MyWorkView';
import OutreachComposerModal from './OutreachComposerModal';
import OutreachView from './OutreachView';
import PartnersView from './PartnersView';
import PipelineView from './PipelineView';
import ProjectsView from './ProjectsView';
import SettingsView from './SettingsView';
import TeamCvView from './TeamCvView';
import TemplatesView from './TemplatesView';

type NavTab =
  | 'my-work'
  | 'dashboard'
  | 'pipeline'
  | 'companies'
  | 'company-profile'
  | 'contacts'
  | 'inbox'
  | 'outreach'
  | 'partners'
  | 'employees'
  | 'projects'
  | 'team-cv'
  | 'my-resumes'
  | 'aces-profile'
  | 'discovery'
  | 'templates'
  | 'settings';

const TAB_TITLES: Record<NavTab, string> = {
  'my-work': 'My Work',
  dashboard: 'Management Dashboard',
  pipeline: 'Opportunity Pipeline',
  companies: 'Companies & Intake',
  'company-profile': 'Company Research Profile',
  contacts: 'Contacts Directory',
  inbox: 'Shared Inbox',
  outreach: 'Outreach History',
  partners: 'Partners & Contracts',
  employees: 'Employees & Talent Bench',
  projects: 'Projects & Batch Resumes',
  'team-cv': 'Team / Project CV Creator',
  'my-resumes': 'My Project Resumes',
  'aces-profile': 'ACES Company Profile & AI Docs',
  discovery: 'AI Lead Hunter & Discovery',
  templates: 'Templates & Insights',
  settings: 'Team & Settings',
};

export default function WorkspaceApp({ initialData }: { initialData: WorkspacePayload }) {
  const router = useRouter();
  const [data, setData] = useState<WorkspacePayload>(initialData);
  const [activeTab, setActiveTab] = useState<NavTab>('my-work');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [drawerCompanyId, setDrawerCompanyId] = useState<string | null>(null);
  const [drawerEmployeeId, setDrawerEmployeeId] = useState<string | null>(null);
  const [employeeDrawerTab, setEmployeeDrawerTab] = useState<EmployeeDrawerTab>('profile');
  const [teamCvInitialProjectId, setTeamCvInitialProjectId] = useState<string | undefined>(undefined);
  const [profileCompanyId, setProfileCompanyId] = useState<string>(
    initialData.companies[0]?.id || ''
  );
  const [drawerToolTab, setDrawerToolTab] = useState<CompanyDrawerToolTab>('scorer');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [composerState, setComposerState] = useState<{
    open: boolean;
    companyId?: string;
    opportunityId?: string;
    contactId?: string;
    externalMode?: boolean;
    initialDraft?: {
      channel?: 'email' | 'linkedin' | 'whatsapp' | 'call' | 'vendor_application' | 'meeting';
      subject?: string;
      body?: string;
      pitchSummary?: string;
      serviceLine?: TemplateServiceLine;
    };
  }>({ open: false });
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const isAdminOrManager =
    data.currentUser.role === 'admin' || data.currentUser.role === 'manager';

  const ownEmployee = useMemo(() => {
    const emailLow = data.currentUser.email.toLowerCase();
    return (
      (data.employees || []).find((e) => e.team_member_id === data.currentUser.id) ||
      (data.employees || []).find((e) => e.email && e.email.toLowerCase() === emailLow) ||
      null
    );
  }, [data.employees, data.currentUser]);

  const ownResumeCount = useMemo(() => {
    if (!ownEmployee) return 0;
    return (data.projectResumes || []).filter(
      (r) => r.employee_id === ownEmployee.id && r.status === 'finalized'
    ).length;
  }, [data.projectResumes, ownEmployee]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const openCompanyDrawer = useCallback((companyId: string, toolTab?: CompanyDrawerToolTab) => {
    setDrawerEmployeeId(null);
    setDrawerToolTab(toolTab || 'scorer');
    setDrawerCompanyId(companyId);
  }, []);

  const openEmployeeDrawer = useCallback((employeeId: string, tab?: EmployeeDrawerTab) => {
    setDrawerCompanyId(null);
    setEmployeeDrawerTab(tab || 'profile');
    setDrawerEmployeeId(employeeId);
  }, []);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 4200);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/workspace', { cache: 'no-store' });
      if (res.status === 401) {
        router.replace('/login');
        return;
      }
      if (!res.ok) throw new Error('Failed to refresh workspace');
      const next = (await res.json()) as WorkspacePayload;
      setData(next);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Refresh failed', true);
    } finally {
      setRefreshing(false);
    }
  }, [router, showToast]);

  async function apiMutate<T = Record<string, unknown>>(
    url: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: unknown
  ): Promise<T> {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      throw new Error(json.error || `Request failed (${res.status})`);
    }
    await refreshWorkspace();
    return json;
  }

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  // Live badge counts
  const myUrgentCount = useMemo(() => {
    return data.opportunities.filter(
      (o) =>
        o.owner_id === data.currentUser.id &&
        ACTIVE_STAGES.includes(o.stage) &&
        (isOverdue(o.next_action_date, o.paused_until) ||
          isDueToday(o.next_action_date, o.paused_until))
    ).length;
  }, [data.opportunities, data.currentUser.id]);

  const activeOppCount = useMemo(
    () => data.opportunities.filter((o) => ACTIVE_STAGES.includes(o.stage)).length,
    [data.opportunities]
  );

  const unworkedCompanyCount = useMemo(
    () =>
      data.companies.filter(
        (c) =>
          !getCompanyWorkflowInfo(c, data.opportunities, data.outreachLogs, data.partners)
            .archivedFromCompanyList
      ).length,
    [data.companies, data.opportunities, data.outreachLogs, data.partners]
  );

  const activeOutreachCount = useMemo(() => {
    const companyMap = new Map(data.companies.map((c) => [c.id, c]));
    return data.outreachLogs.filter((l) => {
      const comp = companyMap.get(l.company_id);
      const isPartner = comp ? Boolean(findMatchingPartnerForCompany(comp, data.partners)) : false;
      return !isPartner && !isOutreachFailedOrArchived(l);
    }).length;
  }, [data.outreachLogs, data.companies, data.partners]);

  const activePartnerCount = useMemo(
    () => data.partners.filter((p) => !isPartnerPastOrArchived(p)).length,
    [data.partners]
  );

  const unreadInboxCount = useMemo(
    () => (data.inboundEmails || []).filter((e) => e.status === 'unread').length,
    [data.inboundEmails]
  );

  const pendingDiscoveryCount = useMemo(
    () => data.discoveryMatches.filter((m) => m.status === 'pending').length,
    [data.discoveryMatches]
  );

  const savedIntelCount = useMemo(
    () =>
      Object.values(data.companyIntel || {}).filter(
        (intel) =>
          Boolean(
            intel?.fit_check ||
              intel?.lead_score ||
              intel?.deep_research ||
              (intel?.deal_coach_notes && intel.deal_coach_notes.length > 0) ||
              intel?.sequence ||
              intel?.outreach_draft
          )
      ).length,
    [data.companyIntel]
  );

  const openCompanyProfile = useCallback((companyId: string) => {
    setProfileCompanyId(companyId);
    setDrawerCompanyId(null);
    setActiveTab('company-profile');
    setMobileMenuOpen(false);
  }, []);

  async function handleSaveCompanyIntel(companyId: string, payload: Record<string, unknown>) {
    await apiMutate(`/api/companies/${companyId}/intel`, 'PATCH', payload);
  }

  const handleAutosaveDraft = useCallback(
    async (
      companyId: string,
      draft: Omit<SavedOutreachDraftIntel, 'saved_at' | 'saved_by' | 'saved_by_id'> | null
    ) => {
      const res = await fetch(`/api/companies/${companyId}/intel`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outreach_draft: draft }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        intel?: CompanyIntelProfile;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || `Autosave failed (${res.status})`);
      }
      if (json.intel) {
        setData((prev) => ({
          ...prev,
          companyIntel: {
            ...(prev.companyIntel || {}),
            [companyId]: json.intel!,
          },
        }));
      }
    },
    []
  );

  const drawerCompany = useMemo(
    () => data.companies.find((c) => c.id === drawerCompanyId) || null,
    [data.companies, drawerCompanyId]
  );

  const drawerEmployee = useMemo(
    () => (data.employees || []).find((e) => e.id === drawerEmployeeId) || null,
    [data.employees, drawerEmployeeId]
  );

  const profileCompany = useMemo(
    () =>
      data.companies.find((c) => c.id === profileCompanyId) ||
      data.companies[0] ||
      null,
    [data.companies, profileCompanyId]
  );

  function handleOpenReplyComposer(email: InboundEmail) {
    const cleanSubject = /^re:/i.test(email.subject)
      ? email.subject
      : `Re: ${email.subject || 'Following up'}`;
    const firstName = email.from_name
      ? email.from_name.replace(/\s*\([^)]*\)\s*/g, ' ').trim().split(/\s+/)[0]
      : '';
    setComposerState({
      open: true,
      companyId: email.company_id || undefined,
      contactId: email.contact_id || undefined,
      externalMode: !email.company_id,
      initialDraft: {
        channel: 'email',
        subject: cleanSubject,
        body: `Hi ${firstName || 'there'},\n\nThanks for getting back to me.`,
        pitchSummary: `Reply to inbound email from ${email.from_email} (${email.subject})`,
      },
    });
  }

  async function handleMoveCompanyToPipeline(company: Company) {
    await apiMutate('/api/opportunities', 'POST', {
      company_id: company.id,
      title: `${company.name} — ACES Pilot`,
      owner_id: company.owner_id || data.currentUser.id,
      stage: 'new',
      service_line: company.service_fit[0] || 'annotation_data',
      estimated_value: 25000,
      source: company.source || 'Company List',
      next_action: 'Draft initial pitch & confirm decision-maker',
      next_action_date: addDaysIsoDate(1),
    });
    showToast(`Moved ${company.name} to Pipeline (archived from Company List).`);
  }

  async function handleConvertToPartner(company: Company, opportunityId?: string | null) {
    const existing = findMatchingPartnerForCompany(company, data.partners);
    if (existing) {
      showToast(`${company.name} is already in Partners.`);
      navTo('partners');
      return;
    }
    const compContacts = data.contacts.filter((c) => c.company_id === company.id);
    const primary = compContacts.find((c) => c.is_primary) || compContacts[0];
    await apiMutate('/api/partners', 'POST', {
      company_id: company.id,
      partner_name: company.name,
      contact_name: primary?.full_name || '',
      contact_email: primary?.email || '',
      website: company.website || '',
      status: 'active',
      agreed_rate: '',
      billing_cycle: 'Monthly',
      next_action: 'Finalize contract, jobs & agreed rate',
      next_action_date: addDaysIsoDate(3),
      owner_id: company.owner_id || data.currentUser.id,
      notes: company.proposed_pitch || '',
    });
    if (opportunityId) {
      await apiMutate(`/api/opportunities/${opportunityId}`, 'PATCH', { stage: 'won' });
    }
    showToast(`${company.name} converted to Active Partner!`);
    navTo('partners');
  }

  const openComposer = (
    companyId?: string,
    opportunityId?: string,
    initialDraft?: {
      channel?: 'email' | 'linkedin' | 'whatsapp' | 'call' | 'vendor_application' | 'meeting';
      subject?: string;
      body?: string;
      pitchSummary?: string;
      serviceLine?: TemplateServiceLine;
    }
  ) => {
    setComposerState({ open: true, companyId, opportunityId, initialDraft });
  };

  function navTo(tab: NavTab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  return (
    <div className="app-shell">
      {mobileMenuOpen && (
        <div
          className="overlay"
          style={{ zIndex: 45 }}
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Persistent ACES Sidebar */}
      <aside className={`sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div className="sidebar-brand" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="aces-brand">
            <InteractiveAcesLogo size={42} animate={refreshing} />
            <span>
              ACES<br />INTELLIGENCE
              <span className="aces-brand-sub">LEADS CRM</span>
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm mobile-menu-btn"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <div className="nav-group-label">Daily Execution</div>
        <nav className="nav-list" aria-label="Primary navigation">
          <button
            type="button"
            className={`nav-item ${activeTab === 'my-work' ? 'active' : ''}`}
            onClick={() => navTo('my-work')}
          >
            <span className="nav-item-left">
              <CheckSquare size={16} /> My Work
            </span>
            {myUrgentCount > 0 && <span className="nav-count alert">{myUrgentCount}</span>}
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => navTo('dashboard')}
          >
            <span className="nav-item-left">
              <BarChart3 size={16} /> Dashboard
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'pipeline' ? 'active' : ''}`}
            onClick={() => navTo('pipeline')}
          >
            <span className="nav-item-left">
              <Kanban size={16} /> Pipeline
            </span>
            <span className="nav-count">{activeOppCount}</span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'companies' ? 'active' : ''}`}
            onClick={() => navTo('companies')}
          >
            <span className="nav-item-left">
              <Building2 size={16} /> Companies
            </span>
            <span className="nav-count" title="Unworked companies in Company List">
              {unworkedCompanyCount}
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'company-profile' ? 'active' : ''}`}
            onClick={() => navTo('company-profile')}
          >
            <span className="nav-item-left">
              <FileSearch size={16} /> Company Profiles
            </span>
            {savedIntelCount > 0 && (
              <span className="nav-count" title="Companies with saved research intel">
                {savedIntelCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'contacts' ? 'active' : ''}`}
            onClick={() => navTo('contacts')}
          >
            <span className="nav-item-left">
              <Users size={16} /> Contacts
            </span>
            <span className="nav-count" title="Saved people, emails & phone numbers">
              {data.contacts.length}
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'inbox' ? 'active' : ''}`}
            onClick={() => navTo('inbox')}
          >
            <span className="nav-item-left">
              <Inbox size={16} /> Shared Inbox
            </span>
            {unreadInboxCount > 0 ? (
              <span className="nav-count alert" title="Unread inbound replies">
                {unreadInboxCount}
              </span>
            ) : (
              <span className="nav-count" title="Total received emails">
                {(data.inboundEmails || []).length}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'outreach' ? 'active' : ''}`}
            onClick={() => navTo('outreach')}
          >
            <span className="nav-item-left">
              <Mail size={16} /> Outreach
            </span>
            <span className="nav-count" title="Active outreach entries">
              {activeOutreachCount}
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'partners' ? 'active' : ''}`}
            onClick={() => navTo('partners')}
          >
            <span className="nav-item-left">
              <Handshake size={16} /> Partners
            </span>
            <span className="nav-count" title="Active partners">
              {activePartnerCount}
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'employees' ? 'active' : ''}`}
            onClick={() => navTo('employees')}
          >
            <span className="nav-item-left">
              <Briefcase size={16} /> Employees
            </span>
            <span className="nav-count" title="Employees & talent bench">
              {(data.employees || []).length}
            </span>
          </button>

          {isAdminOrManager && (
            <>
              <button
                type="button"
                className={`nav-item ${activeTab === 'projects' ? 'active' : ''}`}
                onClick={() => navTo('projects')}
              >
                <span className="nav-item-left">
                  <FolderKanban size={16} /> Projects &amp; Resumes
                </span>
                <span className="nav-count" title="ACES staffing & batch resume projects">
                  {(data.resumeProjects || []).length}
                </span>
              </button>

              <button
                type="button"
                className={`nav-item ${activeTab === 'team-cv' ? 'active' : ''}`}
                onClick={() => {
                  setTeamCvInitialProjectId(undefined);
                  navTo('team-cv');
                }}
              >
                <span className="nav-item-left">
                  <Users size={16} /> Team / Project CV
                </span>
                <span className="nav-count" title="Saved ACES Team / Project CV packets">
                  {(data.teamCvs || []).length}
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            className={`nav-item ${activeTab === 'my-resumes' ? 'active' : ''}`}
            onClick={() => navTo('my-resumes')}
          >
            <span className="nav-item-left">
              <UserCheck size={16} /> My Project Resumes
            </span>
            <span className="nav-count" title="Your finalized project resumes">
              {ownResumeCount}
            </span>
          </button>
        </nav>

        <div className="nav-group-label">Intelligence &amp; Ops</div>
        <nav className="nav-list" aria-label="Intelligence navigation">
          <button
            type="button"
            className={`nav-item ${activeTab === 'aces-profile' ? 'active' : ''}`}
            onClick={() => navTo('aces-profile')}
          >
            <span className="nav-item-left">
              <Award size={16} /> ACES Profile
            </span>
            <span className="nav-count" title="ACES profile knowledge entries">
              {(data.acesProfile?.knowledge_entries || []).length}
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'discovery' ? 'active' : ''}`}
            onClick={() => navTo('discovery')}
          >
            <span className="nav-item-left">
              <Radar size={16} /> AI Lead Hunter
            </span>
            {pendingDiscoveryCount > 0 && (
              <span className="nav-count">{pendingDiscoveryCount}</span>
            )}
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'templates' ? 'active' : ''}`}
            onClick={() => navTo('templates')}
          >
            <span className="nav-item-left">
              <FileText size={16} /> Templates &amp; ROI
            </span>
          </button>

          <button
            type="button"
            className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => navTo('settings')}
          >
            <span className="nav-item-left">
              <Settings size={16} /> Team &amp; Settings
            </span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '0 4px' }}>
            <span
              className={`pill ${data.storageMode === 'supabase' ? 'pill-ok' : 'pill-warn'}`}
              style={{ fontSize: 10.5 }}
            >
              {data.storageMode === 'supabase' ? 'Supabase Live' : 'Local Preview'}
            </span>
            <span
              className={`pill ${data.settings.has_gemini_key ? 'pill-blue' : ''}`}
              style={{ fontSize: 10.5 }}
            >
              {data.settings.has_gemini_key ? 'Gemini Ready' : 'No Gemini Key'}
            </span>
          </div>

          <div className="user-chip">
            <span className="avatar">
              {data.currentUser.full_name.slice(0, 2).toUpperCase()}
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: 13,
                  color: 'var(--ink)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {data.currentUser.full_name}
              </div>
              <div className="mono" style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                {ROLE_LABELS[data.currentUser.role]}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: 6 }}
              title="Sign out"
              onClick={handleLogout}
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-column">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={16} />
            </button>
            <div className="topbar-title-wrap">
              <h1 className="topbar-title">{TAB_TITLES[activeTab]}</h1>
            </div>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPaletteOpen(true)}
              title="Open Global Tools & Command Palette (Cmd/Ctrl+K)"
            >
              <Wrench size={13} /> Tools
              <Search size={12} style={{ opacity: 0.6 }} />
              <span className="topbar-kbd">⌘K</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => openComposer(data.companies[0]?.id)}
            >
              <Sparkles size={13} /> Gemini Pitch
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={refreshing}
              onClick={refreshWorkspace}
              title="Sync latest workspace data"
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            </button>
          </div>
        </header>

        {refreshing && (
          <AcesLoader
            variant="topbar"
            title="Syncing latest ACES workspace data…"
            estimatedMs={1800}
          />
        )}

        <main className="workspace-content">
          {activeTab === 'my-work' && (
            <MyWorkView
              currentUser={data.currentUser}
              team={data.team}
              companies={data.companies}
              contacts={data.contacts}
              opportunities={data.opportunities}
              companyIntel={data.companyIntel || {}}
              staleStageDays={data.settings.stale_stage_days}
              hasGeminiKey={data.settings.has_gemini_key}
              onOpenCompany={openCompanyDrawer}
              onOpenCompanyProfile={openCompanyProfile}
              onOpenComposer={openComposer}
              onUpdateCompany={async (id, patch) => {
                await apiMutate(`/api/companies/${id}`, 'PATCH', patch);
                showToast('Saved company record.');
              }}
              onSaveCompanyIntel={async (companyId, payload) => {
                await handleSaveCompanyIntel(companyId, payload);
                showToast('Saved intel to Company Profile.');
              }}
              onUpdateOpportunity={async (id, patch) => {
                await apiMutate(`/api/opportunities/${id}`, 'PATCH', patch);
                showToast('Updated opportunity.');
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'company-profile' && (
            <CompanyProfileView
              company={profileCompany}
              companies={data.companies}
              currentUser={data.currentUser}
              team={data.team}
              contacts={data.contacts}
              opportunities={data.opportunities}
              outreachLogs={data.outreachLogs}
              companyIntel={data.companyIntel || {}}
              hasGeminiKey={data.settings.has_gemini_key}
              onSelectCompany={(id) => setProfileCompanyId(id)}
              onOpenCompanyDrawer={openCompanyDrawer}
              onUpdateCompany={async (id, patch) => {
                await apiMutate(`/api/companies/${id}`, 'PATCH', patch);
                showToast('Saved company record.');
              }}
              onDeleteCompany={async (id) => {
                await apiMutate(`/api/companies/${id}`, 'DELETE');
                setProfileCompanyId('');
                showToast('Deleted company record.');
              }}
              onCreateContact={async (payload) => {
                const res = await apiMutate<{ contact: Contact }>('/api/contacts', 'POST', payload);
                showToast('Contact saved.');
                return res.contact;
              }}
              onUpdateContact={async (id, patch) => {
                const res = await apiMutate<{ contact: Contact }>(`/api/contacts/${id}`, 'PATCH', patch);
                showToast('Contact updated.');
                return res.contact;
              }}
              onUpdateOpportunity={async (id, patch) => {
                await apiMutate(`/api/opportunities/${id}`, 'PATCH', patch);
                showToast('Opportunity updated.');
              }}
              onUpdateOutreach={async (id, patch) => {
                await apiMutate(`/api/outreach/${id}`, 'PATCH', patch);
                showToast('Outreach updated.');
              }}
              onDeleteOutreach={async (id) => {
                await apiMutate(`/api/outreach/${id}`, 'DELETE');
                showToast('Deleted outreach log.');
              }}
              onSaveCompanyIntel={handleSaveCompanyIntel}
              onOpenComposer={openComposer}
              onToast={showToast}
            />
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              team={data.team}
              companies={data.companies}
              opportunities={data.opportunities}
              outreachLogs={data.outreachLogs}
              staleStageDays={data.settings.stale_stage_days}
              hasGeminiKey={data.settings.has_gemini_key}
              onOpenCompany={openCompanyDrawer}
              onOpenComposer={openComposer}
              onToast={showToast}
            />
          )}

          {activeTab === 'pipeline' && (
            <PipelineView
              currentUser={data.currentUser}
              team={data.team}
              companies={data.companies}
              opportunities={data.opportunities}
              partners={data.partners}
              companyIntel={data.companyIntel || {}}
              staleStageDays={data.settings.stale_stage_days}
              onOpenCompany={openCompanyDrawer}
              onGoToCompanies={() => navTo('companies')}
              onOpenComposer={openComposer}
              onConvertToPartner={handleConvertToPartner}
              onCreateOpportunity={async (payload) => {
                await apiMutate('/api/opportunities', 'POST', payload);
                showToast('Opportunity created.');
              }}
              onUpdateOpportunity={async (id, patch) => {
                await apiMutate(`/api/opportunities/${id}`, 'PATCH', patch);
                showToast('Pipeline updated.');
              }}
              onBatchAssignOpportunities={async (ids, ownerId) => {
                const res = await apiMutate<{ updatedCount: number }>(
                  '/api/opportunities/batch',
                  'POST',
                  { action: 'assign', ids, owner_id: ownerId }
                );
                showToast(
                  `Assigned ${res.updatedCount} pipeline opportunit${res.updatedCount === 1 ? 'y' : 'ies'}.`
                );
              }}
              onBatchDeleteOpportunities={async (ids) => {
                const res = await apiMutate<{ deletedCount: number }>(
                  '/api/opportunities/batch',
                  'POST',
                  { action: 'delete', ids }
                );
                showToast(
                  `Deleted ${res.deletedCount} pipeline opportunit${res.deletedCount === 1 ? 'y' : 'ies'}.`
                );
              }}
            />
          )}

          {activeTab === 'companies' && (
            <CompaniesView
              currentUser={data.currentUser}
              team={data.team}
              companies={data.companies}
              contacts={data.contacts}
              opportunities={data.opportunities}
              outreachLogs={data.outreachLogs}
              partners={data.partners}
              hasGeminiKey={data.settings.has_gemini_key}
              settings={data.settings}
              onOpenCompany={openCompanyDrawer}
              onGoToHunter={() => navTo('discovery')}
              onOpenComposer={openComposer}
              onMoveToPipeline={handleMoveCompanyToPipeline}
              onCreateCompany={async (payload) => {
                const res = await apiMutate<{
                  company: Company;
                  contact: Contact | null;
                  opportunity: Opportunity | null;
                }>('/api/companies', 'POST', payload);
                showToast('Prospect saved to ACES Leads.');
                return res;
              }}
              onUpdateCompanyOwner={async (id, ownerId) => {
                await apiMutate(`/api/companies/${id}`, 'PATCH', { owner_id: ownerId });
                showToast('Company owner updated.');
              }}
              onBulkUpdateCompanies={async (updates) => {
                for (const item of updates) {
                  const res = await fetch(`/api/companies/${item.id}`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(item.patch),
                  });
                  if (!res.ok) {
                    const json = (await res.json().catch(() => ({}))) as { error?: string };
                    throw new Error(json.error || `Update failed (${res.status})`);
                  }
                }
                await refreshWorkspace();
                showToast(
                  `Applied calibrated qualification to ${updates.length} compan${updates.length === 1 ? 'y' : 'ies'}.`
                );
              }}
              onBatchAssignCompanies={async (ids, ownerId, includeOpportunities) => {
                const res = await apiMutate<{
                  updatedCompanies: number;
                  updatedOpportunities: number;
                }>('/api/companies/batch', 'POST', {
                  action: 'assign',
                  ids,
                  owner_id: ownerId,
                  include_opportunities: includeOpportunities,
                });
                const oppSuffix =
                  includeOpportunities && res.updatedOpportunities > 0
                    ? ` & ${res.updatedOpportunities} linked opportunit${res.updatedOpportunities === 1 ? 'y' : 'ies'}`
                    : '';
                showToast(
                  `Assigned ${res.updatedCompanies} compan${res.updatedCompanies === 1 ? 'y' : 'ies'}${oppSuffix}.`
                );
              }}
              onBatchDeleteCompanies={async (ids) => {
                const res = await apiMutate<{ deletedCount: number }>(
                  '/api/companies/batch',
                  'POST',
                  { action: 'delete', ids }
                );
                if (drawerCompanyId && ids.includes(drawerCompanyId)) {
                  setDrawerCompanyId(null);
                }
                showToast(
                  `Deleted ${res.deletedCount} compan${res.deletedCount === 1 ? 'y' : 'ies'}.`
                );
              }}
              onImportCsv={async (payload) => {
                return apiMutate<{
                  createdCount: number;
                  mergedCount: number;
                  duplicateCount: number;
                  contactsCreatedCount?: number;
                  opportunitiesCreatedCount?: number;
                  errorCount: number;
                }>('/api/companies/import', 'POST', payload);
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'contacts' && (
            <ContactsView
              companies={data.companies}
              contacts={data.contacts}
              opportunities={data.opportunities}
              outreachLogs={data.outreachLogs}
              partners={data.partners}
              onOpenCompany={openCompanyDrawer}
              onOpenComposer={(cid, oid, ctId) =>
                setComposerState({
                  open: true,
                  companyId: cid,
                  opportunityId: oid,
                  contactId: ctId,
                })
              }
              onCreateContact={async (payload: Partial<Contact>) => {
                const res = await apiMutate<{ contact: Contact }>('/api/contacts', 'POST', payload);
                showToast('Contact added.');
                return res.contact;
              }}
              onUpdateContact={async (id: string, patch: Partial<Contact>) => {
                const res = await apiMutate<{ contact: Contact }>(`/api/contacts/${id}`, 'PATCH', patch);
                showToast('Contact updated.');
                return res.contact;
              }}
              onDeleteContact={async (id: string) => {
                await apiMutate(`/api/contacts/${id}`, 'DELETE');
                showToast('Contact deleted.');
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'inbox' && (
            <InboxView
              currentUser={data.currentUser}
              team={data.team}
              companies={data.companies}
              contacts={data.contacts}
              outreachLogs={data.outreachLogs}
              inboundEmails={data.inboundEmails || []}
              settings={data.settings}
              onRefreshWorkspace={refreshWorkspace}
              onUpdateEmail={async (id, patch) => {
                await apiMutate(`/api/mail/${id}`, 'PATCH', patch);
              }}
              onDeleteEmail={async (id) => {
                await apiMutate(`/api/mail/${id}`, 'DELETE');
                showToast('Inbound email deleted.');
              }}
              onCreateContact={async (payload) => {
                const res = await apiMutate<{ contact: Contact }>('/api/contacts', 'POST', payload);
                return res.contact;
              }}
              onOpenCompany={openCompanyDrawer}
              onOpenReplyComposer={handleOpenReplyComposer}
              onToast={showToast}
            />
          )}

          {activeTab === 'outreach' && (
            <OutreachView
              currentUser={data.currentUser}
              team={data.team}
              companies={data.companies}
              contacts={data.contacts}
              opportunities={data.opportunities}
              outreachLogs={data.outreachLogs}
              partners={data.partners}
              hasGeminiKey={data.settings.has_gemini_key}
              onOpenCompany={openCompanyDrawer}
              onOpenComposer={openComposer}
              onOpenExternalOutreach={() =>
                setComposerState({ open: true, externalMode: true })
              }
              onConvertToPartner={handleConvertToPartner}
              onUpdateOutreach={async (id, patch) => {
                await apiMutate(`/api/outreach/${id}`, 'PATCH', patch);
                showToast('Outreach updated.');
              }}
              onDeleteOutreach={async (id) => {
                await apiMutate(`/api/outreach/${id}`, 'DELETE');
                showToast('Deleted outreach log.');
              }}
              onBatchDeleteOutreach={async (ids) => {
                const res = await apiMutate<{ deletedCount: number }>(
                  '/api/outreach/batch',
                  'POST',
                  { action: 'delete', ids }
                );
                showToast(
                  `Deleted ${res.deletedCount} outreach entr${res.deletedCount === 1 ? 'y' : 'ies'}.`
                );
              }}
              onUpdateOpportunity={async (id, patch) => {
                await apiMutate(`/api/opportunities/${id}`, 'PATCH', patch);
                showToast('Opportunity updated.');
              }}
              onBatchAssignOutreach={async (ids, ownerId) => {
                const res = await apiMutate<{ updatedCount: number }>(
                  '/api/outreach/batch',
                  'POST',
                  { action: 'assign', ids, owner_id: ownerId }
                );
                showToast(
                  `Assigned ${res.updatedCount} outreach entr${res.updatedCount === 1 ? 'y' : 'ies'}.`
                );
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'partners' && (
            <PartnersView
              currentUser={data.currentUser}
              team={data.team}
              companies={data.companies}
              contacts={data.contacts}
              partners={data.partners}
              onOpenCompany={openCompanyDrawer}
              onCreatePartner={async (payload: Partial<PartnerRecord>) => {
                await apiMutate('/api/partners', 'POST', payload);
                showToast('Partner added.');
              }}
              onUpdatePartner={async (id: string, patch: Partial<PartnerRecord>) => {
                await apiMutate(`/api/partners/${id}`, 'PATCH', patch);
                showToast('Partner updated.');
              }}
              onDeletePartner={async (id: string) => {
                await apiMutate(`/api/partners/${id}`, 'DELETE');
                showToast('Partner removed.');
              }}
            />
          )}

          {activeTab === 'employees' && (
            <EmployeesView
              employees={data.employees || []}
              hasGeminiKey={data.settings.has_gemini_key}
              onOpenEmployee={openEmployeeDrawer}
              onOpenProjects={isAdminOrManager ? () => navTo('projects') : undefined}
              onCreateEmployee={async (payload) => {
                const res = await apiMutate<{ employee: EmployeeRecord }>(
                  '/api/employees',
                  'POST',
                  payload
                );
                showToast(`Added ${res.employee.full_name} to talent bench.`);
                return res.employee;
              }}
              onDeleteEmployee={async (id: string) => {
                await apiMutate(`/api/employees/${id}`, 'DELETE');
                if (drawerEmployeeId === id) setDrawerEmployeeId(null);
                showToast('Employee deleted.');
              }}
              onBatchDeleteEmployees={async (ids: string[]) => {
                const res = await apiMutate<{ deletedCount: number }>(
                  '/api/employees/batch',
                  'POST',
                  { action: 'delete', ids }
                );
                if (drawerEmployeeId && ids.includes(drawerEmployeeId)) {
                  setDrawerEmployeeId(null);
                }
                showToast(
                  `Deleted ${res.deletedCount} employee${res.deletedCount === 1 ? '' : 's'}.`
                );
              }}
              onBatchUpdateEmployees={async (payload: {
                action: 'update_status' | 'update_domain';
                ids: string[];
                availability?: EmployeeAvailability;
                domain?: string;
              }) => {
                const res = await apiMutate<{ updatedCount: number }>(
                  '/api/employees/batch',
                  'POST',
                  payload
                );
                showToast(
                  `Updated ${res.updatedCount} employee${res.updatedCount === 1 ? '' : 's'}.`
                );
              }}
              onImportEmployees={async (payload) => {
                return apiMutate<{
                  createdCount: number;
                  mergedCount: number;
                  duplicateCount: number;
                  errorCount: number;
                }>('/api/employees/import', 'POST', payload);
              }}
              onToast={showToast}
              onRefreshWorkspace={refreshWorkspace}
            />
          )}

          {activeTab === 'projects' && isAdminOrManager && (
            <ProjectsView
              projects={data.resumeProjects || []}
              projectResumes={data.projectResumes || []}
              batchRuns={data.resumeBatchRuns || []}
              employees={data.employees || []}
              companies={data.companies}
              partners={data.partners}
              hasGeminiKey={data.settings.has_gemini_key}
              onCreateProject={async (payload) => {
                const res = await apiMutate<{ project: ResumeProject }>(
                  '/api/projects',
                  'POST',
                  payload
                );
                return res.project;
              }}
              onUpdateProject={async (id, patch) => {
                const res = await apiMutate<{ project: ResumeProject }>(
                  `/api/projects/${id}`,
                  'PATCH',
                  patch
                );
                return res.project;
              }}
              onDeleteProject={async (id) => {
                await apiMutate(`/api/projects/${id}`, 'DELETE');
              }}
              onOpenEmployee={(empId) => openEmployeeDrawer(empId, 'profile')}
              onCreateTeamCv={(projId) => {
                setTeamCvInitialProjectId(projId);
                navTo('team-cv');
              }}
              onRefreshWorkspace={refreshWorkspace}
              onToast={showToast}
            />
          )}

          {activeTab === 'team-cv' && isAdminOrManager && (
            <TeamCvView
              key={teamCvInitialProjectId || 'default-team-cv'}
              teamCvs={data.teamCvs || []}
              projects={data.resumeProjects || []}
              employees={data.employees || []}
              team={data.team || []}
              companies={data.companies}
              acesProfile={data.acesProfile}
              hasGeminiKey={data.settings.has_gemini_key}
              initialProjectId={teamCvInitialProjectId}
              onRefreshWorkspace={refreshWorkspace}
              onOpenEmployee={(empId) => openEmployeeDrawer(empId, 'profile')}
              onToast={showToast}
            />
          )}

          {activeTab === 'my-resumes' && (
            <MyProjectResumesView
              key={`${data.currentUser.id}-${ownEmployee?.profile_updated_at || 'none'}`}
              currentUser={data.currentUser}
              employee={ownEmployee}
              projectResumes={data.projectResumes || []}
              projects={data.resumeProjects || []}
              companies={data.companies}
              onRefreshWorkspace={refreshWorkspace}
              onToast={showToast}
            />
          )}

          {activeTab === 'aces-profile' && (
            <AcesProfileView
              acesProfile={data.acesProfile}
              currentUser={data.currentUser}
              companies={data.companies}
              partners={data.partners}
              employees={data.employees || []}
              hasGeminiKey={data.settings.has_gemini_key}
              onUpdateAcesProfile={async (patch) => {
                const res = await apiMutate<{ profile: AcesCompanyProfile }>(
                  '/api/aces-profile',
                  'PATCH',
                  patch
                );
                return res.profile;
              }}
              onRefreshWorkspace={refreshWorkspace}
              onToast={showToast}
            />
          )}

          {activeTab === 'discovery' && (
            <DiscoveryView
              currentUser={data.currentUser}
              team={data.team}
              alerts={data.discoveryAlerts}
              matches={data.discoveryMatches}
              hasGeminiKey={data.settings.has_gemini_key}
              onDiscoveryAction={async (payload) => apiMutate('/api/discovery', 'POST', payload)}
              onRefreshWorkspace={refreshWorkspace}
              onOpenComposer={openComposer}
              onToast={showToast}
            />
          )}

          {activeTab === 'templates' && (
            <TemplatesView
              templates={data.templates}
              outreachLogs={data.outreachLogs}
              opportunities={data.opportunities}
              companies={data.companies}
              onCreateTemplate={async (payload) => {
                await apiMutate('/api/templates', 'POST', payload);
              }}
              onUpdateTemplate={async (id, patch) => {
                await apiMutate(`/api/templates/${id}`, 'PATCH', patch);
              }}
              onDeleteTemplate={async (id) => {
                await apiMutate(`/api/templates/${id}`, 'DELETE');
              }}
              onToast={showToast}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              currentUser={data.currentUser}
              storageMode={data.storageMode}
              googleAuthEnabled={data.googleAuthEnabled}
              team={data.team}
              csvImports={data.csvImports}
              settings={data.settings}
              onInviteMember={async (payload) => {
                await apiMutate('/api/team', 'POST', payload);
              }}
              onUpdateMember={async (payload: { id: string; role?: Role; active?: boolean }) => {
                await apiMutate('/api/team', 'PATCH', payload);
                showToast('Team member updated.');
              }}
              onUpdateSettings={async (payload) => {
                await apiMutate('/api/settings', 'PATCH', payload);
              }}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Company Detail Slide-Over Drawer */}
      <CompanyDrawer
        key={`${drawerCompany?.id || 'closed'}-${drawerToolTab}`}
        company={drawerCompany}
        initialToolTab={drawerToolTab}
        onClose={() => setDrawerCompanyId(null)}
        currentUser={data.currentUser}
        team={data.team}
        contacts={data.contacts}
        opportunities={data.opportunities}
        outreachLogs={data.outreachLogs}
        companyIntel={drawerCompany ? (data.companyIntel || {})[drawerCompany.id] || null : null}
        hasGeminiKey={data.settings.has_gemini_key}
        onOpenFullProfile={openCompanyProfile}
        onSaveCompanyIntel={handleSaveCompanyIntel}
        onUpdateCompany={async (id: string, patch: Partial<Company>) => {
          await apiMutate(`/api/companies/${id}`, 'PATCH', patch);
          showToast('Saved company record.');
        }}
        onDeleteCompany={async (id: string) => {
          await apiMutate(`/api/companies/${id}`, 'DELETE');
          showToast('Deleted company record.');
        }}
        onCreateContact={async (payload: Partial<Contact>) => {
          const res = await apiMutate<{ contact: Contact }>('/api/contacts', 'POST', payload);
          showToast('Contact added.');
          return res.contact;
        }}
        onUpdateContact={async (id: string, patch: Partial<Contact>) => {
          const res = await apiMutate<{ contact: Contact }>(`/api/contacts/${id}`, 'PATCH', patch);
          showToast('Contact updated.');
          return res.contact;
        }}
        onDeleteContact={async (id: string) => {
          await apiMutate(`/api/contacts/${id}`, 'DELETE');
          showToast('Contact removed.');
        }}
        onCreateOpportunity={async (payload: Partial<Opportunity>) => {
          await apiMutate('/api/opportunities', 'POST', payload);
          showToast('Opportunity created.');
        }}
        onUpdateOpportunity={async (id: string, patch: Partial<Opportunity>) => {
          await apiMutate(`/api/opportunities/${id}`, 'PATCH', patch);
          showToast('Opportunity updated.');
        }}
        onUpdateOutreach={async (id, patch) => {
          await apiMutate(`/api/outreach/${id}`, 'PATCH', patch);
          showToast('Outreach updated.');
        }}
        onDeleteOutreach={async (id) => {
          await apiMutate(`/api/outreach/${id}`, 'DELETE');
          showToast('Deleted outreach log.');
        }}
        onOpenComposer={openComposer}
        onToast={showToast}
      />

      {/* Employee Detail & AI Resume Tailor Slide-Over Drawer */}
      <EmployeeDrawer
        key={`${drawerEmployee?.id || 'closed'}-${employeeDrawerTab}`}
        employee={drawerEmployee}
        initialTab={employeeDrawerTab}
        onClose={() => setDrawerEmployeeId(null)}
        companies={data.companies}
        partners={data.partners}
        projects={data.resumeProjects || []}
        projectResumes={data.projectResumes || []}
        hasGeminiKey={data.settings.has_gemini_key}
        onUpdateEmployee={async (id: string, patch: Record<string, unknown>) => {
          const res = await apiMutate<{ employee: EmployeeRecord }>(
            `/api/employees/${id}`,
            'PATCH',
            patch
          );
          showToast('Saved employee record.');
          return res.employee;
        }}
        onDeleteEmployee={async (id: string) => {
          await apiMutate(`/api/employees/${id}`, 'DELETE');
          showToast('Employee deleted.');
        }}
        onRefreshWorkspace={refreshWorkspace}
        onToast={showToast}
      />

      {/* Global Command Palette & Tools Launcher (Cmd/Ctrl+K) */}
      <CommandPalette
        key={paletteOpen ? 'palette-open' : 'palette-closed'}
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        companies={data.companies}
        contacts={data.contacts}
        opportunities={data.opportunities}
        employees={data.employees || []}
        onOpenCompany={openCompanyDrawer}
        onOpenEmployee={openEmployeeDrawer}
        onOpenComposer={openComposer}
        onNavigateTab={navTo}
      />

      {/* Reusable Gemini AI Outreach Composer Modal */}
      <OutreachComposerModal
        key={`${composerState.open ? 'open' : 'closed'}-${composerState.externalMode ? 'ext' : 'crm'}-${composerState.companyId || ''}-${composerState.opportunityId || ''}-${composerState.contactId || ''}-${composerState.initialDraft?.subject || ''}`}
        open={composerState.open}
        onClose={() => setComposerState({ open: false })}
        currentUser={data.currentUser}
        team={data.team}
        companies={data.companies}
        contacts={data.contacts}
        opportunities={data.opportunities}
        templates={data.templates}
        companyIntel={data.companyIntel || {}}
        hasGeminiKey={data.settings.has_gemini_key}
        initialCompanyId={composerState.companyId}
        initialOpportunityId={composerState.opportunityId}
        initialContactId={composerState.contactId}
        initialExternalMode={Boolean(composerState.externalMode)}
        initialDraft={composerState.initialDraft}
        onSaveOutreach={async (payload) => {
          await apiMutate('/api/outreach', 'POST', payload);
          showToast('Outreach logged to shared timeline.');
        }}
        onAutosaveDraft={handleAutosaveDraft}
        onCreateContact={async (payload: Partial<Contact>) => {
          const res = await apiMutate<{ contact: Contact }>('/api/contacts', 'POST', payload);
          showToast('Contact saved to company.');
          return res.contact;
        }}
        onUpdateContact={async (id: string, patch: Partial<Contact>) => {
          const res = await apiMutate<{ contact: Contact }>(`/api/contacts/${id}`, 'PATCH', patch);
          showToast('Contact updated.');
          return res.contact;
        }}
        onUpdateCompany={async (id: string, patch: Partial<Company>) => {
          await apiMutate(`/api/companies/${id}`, 'PATCH', patch);
          showToast('Saved contact form to company.');
        }}
        onToast={showToast}
      />

      {/* Mobile Bottom Navigation Bar (shown on screens <= 980px) */}
      <nav className="mobile-bottom-nav" aria-label="Mobile quick navigation">
        <button
          type="button"
          className={`mobile-bottom-item ${activeTab === 'my-work' ? 'active' : ''}`}
          aria-current={activeTab === 'my-work' ? 'page' : undefined}
          onClick={() => navTo('my-work')}
        >
          <span className="mobile-bottom-icon-wrap">
            <CheckSquare size={18} />
            {myUrgentCount > 0 && <span className="mobile-bottom-badge">{myUrgentCount}</span>}
          </span>
          <span>My Work</span>
        </button>

        <button
          type="button"
          className={`mobile-bottom-item ${activeTab === 'pipeline' ? 'active' : ''}`}
          aria-current={activeTab === 'pipeline' ? 'page' : undefined}
          onClick={() => navTo('pipeline')}
        >
          <Kanban size={18} />
          <span>Pipeline</span>
        </button>

        <button
          type="button"
          className={`mobile-bottom-item ${activeTab === 'companies' ? 'active' : ''}`}
          aria-current={activeTab === 'companies' ? 'page' : undefined}
          onClick={() => navTo('companies')}
        >
          <Building2 size={18} />
          <span>Leads</span>
        </button>

        <button
          type="button"
          className={`mobile-bottom-item ${activeTab === 'outreach' ? 'active' : ''}`}
          aria-current={activeTab === 'outreach' ? 'page' : undefined}
          onClick={() => navTo('outreach')}
        >
          <Mail size={18} />
          <span>Outreach</span>
        </button>

        <button
          type="button"
          className={`mobile-bottom-item ${activeTab === 'inbox' ? 'active' : ''}`}
          aria-current={activeTab === 'inbox' ? 'page' : undefined}
          onClick={() => navTo('inbox')}
        >
          <span className="mobile-bottom-icon-wrap">
            <Inbox size={18} />
            {unreadInboxCount > 0 && (
              <span className="mobile-bottom-badge">{unreadInboxCount}</span>
            )}
          </span>
          <span>Inbox</span>
        </button>

        <button
          type="button"
          className={`mobile-bottom-item ${
            mobileMenuOpen ||
            activeTab === 'employees' ||
            activeTab === 'projects' ||
            activeTab === 'my-resumes' ||
            activeTab === 'aces-profile' ||
            activeTab === 'partners' ||
            activeTab === 'company-profile' ||
            activeTab === 'contacts' ||
            activeTab === 'dashboard' ||
            activeTab === 'discovery' ||
            activeTab === 'templates' ||
            activeTab === 'settings'
              ? 'active'
              : ''
          }`}
          onClick={() => setMobileMenuOpen(true)}
        >
          <Menu size={18} />
          <span>More</span>
        </button>
      </nav>

      {toast && (
        <div className={`toast ${toast.isError ? 'toast-error' : ''}`} role="status">
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
