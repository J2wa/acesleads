'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Briefcase,
  Building2,
  CalendarClock,
  FileSearch,
  Gauge,
  Kanban,
  MailCheck,
  MessageSquare,
  Radar,
  Search,
  Send,
  Sparkles,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { formatCurrency, STAGE_LABEL_MAP } from '@/lib/constants';
import type {
  Company,
  CompanyDrawerToolTab,
  Contact,
  EmployeeDrawerTab,
  EmployeeRecord,
  Opportunity,
} from '@/lib/types';

export interface CommandPaletteAction {
  id: string;
  group: 'Tools' | 'Companies' | 'Employees' | 'Contacts' | 'Opportunities';
  title: string;
  subtitle: string;
  badge?: string;
  icon: 'tool' | 'company' | 'employee' | 'contact' | 'opp' | 'scorer' | 'coach' | 'research' | 'reply' | 'sequence' | 'email' | 'radar' | 'sparkles' | 'award';
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  employees?: EmployeeRecord[];
  onOpenCompany: (companyId: string, toolTab?: CompanyDrawerToolTab) => void;
  onOpenEmployee?: (employeeId: string, tab?: EmployeeDrawerTab) => void;
  onOpenComposer: (companyId?: string, opportunityId?: string) => void;
  onNavigateTab: (tab: 'my-work' | 'dashboard' | 'pipeline' | 'companies' | 'company-profile' | 'contacts' | 'outreach' | 'partners' | 'employees' | 'projects' | 'my-resumes' | 'aces-profile' | 'discovery' | 'templates' | 'settings') => void;
}

function renderIcon(icon: CommandPaletteAction['icon']) {
  switch (icon) {
    case 'award':
      return <Award size={14} />;
    case 'scorer':
      return <Gauge size={14} />;
    case 'coach':
      return <MessageSquare size={14} />;
    case 'research':
      return <FileSearch size={14} />;
    case 'reply':
      return <MailCheck size={14} />;
    case 'sequence':
      return <CalendarClock size={14} />;
    case 'email':
      return <Send size={14} />;
    case 'radar':
      return <Radar size={14} />;
    case 'sparkles':
      return <Sparkles size={14} />;
    case 'company':
      return <Building2 size={14} />;
    case 'employee':
      return <Briefcase size={14} />;
    case 'contact':
      return <User size={14} />;
    case 'opp':
      return <Kanban size={14} />;
    default:
      return <Wrench size={14} />;
  }
}

export default function CommandPalette({
  open,
  onClose,
  companies,
  contacts,
  opportunities,
  employees = [],
  onOpenCompany,
  onOpenEmployee,
  onOpenComposer,
  onNavigateTab,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => inputRef.current?.focus(), 10);
      return () => clearTimeout(timer);
    }
  }, [open]);

  const companyMap = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);

  const allItems = useMemo<CommandPaletteAction[]>(() => {
    const q = query.trim().toLowerCase();
    const firstCompany = companies[0];

    const toolActions: CommandPaletteAction[] = [
      {
        id: 'tool-draft-email',
        group: 'Tools',
        title: 'Tool: Draft Outreach Email (ACES Mail + Gemini 4)',
        subtitle: 'Open the outreach composer to generate a team-addressed pitch & open in ACES Mail',
        badge: 'AI Tool',
        icon: 'email',
        run: () => onOpenComposer(firstCompany?.id),
      },
      {
        id: 'tool-batch-score',
        group: 'Tools',
        title: 'Tool: Batch Calibrated Lead Scoring (gemini-decision-1)',
        subtitle: 'Open Companies & Intake to batch-score leads and bulk-apply P0/P1/P2 + service fit',
        badge: 'AI Tool',
        icon: 'scorer',
        run: () => onNavigateTab('companies'),
      },
      {
        id: 'tool-reply-classifier',
        group: 'Tools',
        title: 'Tool: Inbound Reply Classifier + Auto-Follow-Up',
        subtitle: 'Jump to Outreach History to classify a prospect reply & draft an ACES Mail response',
        badge: 'AI Tool',
        icon: 'reply',
        run: () => onNavigateTab('outreach'),
      },
      {
        id: 'tool-stale-rescue',
        group: 'Tools',
        title: 'Tool: Stale Deal Rescue & One-Click Bump',
        subtitle: 'Open Management Dashboard pipeline hygiene alerts to rescue stalled deals',
        badge: 'Sales Tool',
        icon: 'tool',
        run: () => onNavigateTab('dashboard'),
      },
      {
        id: 'tool-sequences',
        group: 'Tools',
        title: 'Tool: Multi-Touch Follow-Up Sequences (Day 1→3→7→14)',
        subtitle: 'Open My Work to track and launch next sequence touches in ACES Mail',
        badge: 'Sales Tool',
        icon: 'sequence',
        run: () => onNavigateTab('my-work'),
      },
      {
        id: 'tool-lead-hunter',
        group: 'Tools',
        title: 'Tool: AI Lead Hunter & Discovery (Gemini 4)',
        subtitle: 'Run grounded multi-channel prospecting across Google, Facebook, and Instagram',
        badge: 'AI Tool',
        icon: 'radar',
        run: () => onNavigateTab('discovery'),
      },
      {
        id: 'tool-employees-bench',
        group: 'Tools',
        title: 'Employees & Talent Bench (Mass Import & Drawer)',
        subtitle: 'Manage employee emails, domains, and master resumes or mass import/delete',
        badge: 'Talent',
        icon: 'employee',
        run: () => onNavigateTab('employees'),
      },
      {
        id: 'tool-projects-batch',
        group: 'Tools',
        title: 'Projects & Batch Resume Generator',
        subtitle: 'Define ACES project requirements, randomize resume designs/experience, and export PDFs + ZIP',
        badge: 'Batch AI',
        icon: 'sparkles',
        run: () => onNavigateTab('projects'),
      },
      {
        id: 'tool-my-resumes',
        group: 'Tools',
        title: 'My Project Resumes & Master Profile',
        subtitle: 'Maintain your master profile, contact visibility toggles & download finalized resumes',
        badge: 'Self-Service',
        icon: 'contact',
        run: () => onNavigateTab('my-resumes'),
      },
      {
        id: 'tool-aces-profile',
        group: 'Tools',
        title: 'ACES Company Profile & Knowledge Base',
        subtitle: 'Maintain ACES company profile, custom knowledge entries, and official doc uploads',
        badge: 'ACES',
        icon: 'award',
        run: () => onNavigateTab('aces-profile'),
      },
      {
        id: 'tool-aces-ai-docs',
        group: 'Tools',
        title: 'Tool: AI Document Generator & Missing-Info Form',
        subtitle: 'Generate ACES proposals, COI/vendor briefs, or answer AI missing-details forms',
        badge: 'AI Tool',
        icon: 'sparkles',
        run: () => onNavigateTab('aces-profile'),
      },
    ];

    if (employees.length > 0 && onOpenEmployee) {
      toolActions.push({
        id: 'tool-resume-tailor',
        group: 'Tools',
        title: `Tool: AI Resume Tailor for ${employees[0].full_name}`,
        subtitle: 'Edit employee resume with Gemini for a specific job description & omit unrelated roles',
        badge: 'AI Tool',
        icon: 'sparkles',
        run: () => onOpenEmployee(employees[0].id, 'tailor'),
      });
    }

    if (firstCompany) {
      toolActions.push(
        {
          id: 'tool-deal-coach',
          group: 'Tools',
          title: `Tool: Deal Coach for ${firstCompany.name}`,
          subtitle: 'Launch stateful Gemini 4 Deal Coach + live Google Search in Company Drawer',
          badge: 'AI Tool',
          icon: 'coach',
          run: () => onOpenCompany(firstCompany.id, 'coach'),
        },
        {
          id: 'tool-deep-research',
          group: 'Tools',
          title: `Tool: Deep Research Dossier for ${firstCompany.name}`,
          subtitle: 'Launch async Deep Research agent (deep-research-preview-04-2026)',
          badge: 'AI Tool',
          icon: 'research',
          run: () => onOpenCompany(firstCompany.id, 'research'),
        }
      );
    }

    const matchedTools = q
      ? toolActions.filter((t) => `${t.title} ${t.subtitle}`.toLowerCase().includes(q))
      : toolActions;

    const matchedCompanies: CommandPaletteAction[] = companies
      .filter((c) => {
        if (!q) return true;
        return `${c.name} ${c.domain} ${c.industry} ${c.priority || ''} ${c.buying_signal}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, q ? 8 : 5)
      .flatMap((c) => {
        const base: CommandPaletteAction = {
          id: `co-${c.id}`,
          group: 'Companies',
          title: c.name,
          subtitle: `${c.industry || 'Company'}${c.domain ? ` · ${c.domain}` : ''}${c.priority ? ` · ${c.priority}` : ''}`,
          badge: 'Open Drawer',
          icon: 'company',
          run: () => onOpenCompany(c.id),
        };
        if (q && c.name.toLowerCase().includes(q)) {
          return [
            base,
            {
              id: `co-score-${c.id}`,
              group: 'Tools',
              title: `Score ${c.name} with Decision 1`,
              subtitle: `Open Calibrated Lead Scorer tool for ${c.name}`,
              badge: 'AI Tool',
              icon: 'scorer',
              run: () => onOpenCompany(c.id, 'scorer'),
            },
            {
              id: `co-coach-${c.id}`,
              group: 'Tools',
              title: `Deal Coach: ${c.name}`,
              subtitle: `Open Stateful Deal Coach tool for ${c.name}`,
              badge: 'AI Tool',
              icon: 'coach',
              run: () => onOpenCompany(c.id, 'coach'),
            },
          ];
        }
        return [base];
      });

    const matchedEmployees: CommandPaletteAction[] = onOpenEmployee
      ? employees
          .filter((emp) => {
            if (!q) return false;
            return `${emp.full_name} ${emp.email} ${emp.domain} ${emp.role_title} ${emp.credentials} ${emp.skills.join(' ')}`
              .toLowerCase()
              .includes(q);
          })
          .slice(0, 6)
          .flatMap((emp) => {
            const base: CommandPaletteAction = {
              id: `emp-${emp.id}`,
              group: 'Employees',
              title: emp.full_name,
              subtitle: `${emp.domain || 'Employee'}${emp.email ? ` · ${emp.email}` : ''}${emp.role_title ? ` · ${emp.role_title}` : ''}`,
              badge: 'Employee Drawer',
              icon: 'employee',
              run: () => onOpenEmployee(emp.id, 'profile'),
            };
            if (q && emp.full_name.toLowerCase().includes(q)) {
              return [
                base,
                {
                  id: `emp-tailor-${emp.id}`,
                  group: 'Tools',
                  title: `Tailor Resume: ${emp.full_name}`,
                  subtitle: `Open Gemini AI Resume Tailor for ${emp.full_name}`,
                  badge: 'AI Tool',
                  icon: 'sparkles',
                  run: () => onOpenEmployee(emp.id, 'tailor'),
                },
              ];
            }
            return [base];
          })
      : [];

    const matchedContacts: CommandPaletteAction[] = contacts
      .filter((ct) => {
        if (!q) return false;
        const co = companyMap.get(ct.company_id);
        return `${ct.full_name} ${ct.role} ${ct.email} ${co?.name || ''}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 6)
      .map((ct) => {
        const co = companyMap.get(ct.company_id);
        return {
          id: `ct-${ct.id}`,
          group: 'Contacts',
          title: ct.full_name,
          subtitle: `${ct.role || 'Contact'} · ${co?.name || 'Company'}${ct.email ? ` · ${ct.email}` : ''}`,
          badge: 'Contact',
          icon: 'contact',
          run: () => onOpenCompany(ct.company_id),
        };
      });

    const matchedOpps: CommandPaletteAction[] = opportunities
      .filter((o) => {
        if (!q) return false;
        const co = companyMap.get(o.company_id);
        return `${o.title} ${o.stage} ${o.next_action} ${co?.name || ''}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 6)
      .map((o) => {
        const co = companyMap.get(o.company_id);
        return {
          id: `opp-${o.id}`,
          group: 'Opportunities',
          title: o.title,
          subtitle: `${co?.name || 'Company'} · ${STAGE_LABEL_MAP[o.stage]} · ${formatCurrency(o.estimated_value)}`,
          badge: STAGE_LABEL_MAP[o.stage],
          icon: 'opp',
          run: () => onOpenCompany(o.company_id),
        };
      });

    return [
      ...matchedTools,
      ...matchedCompanies,
      ...matchedEmployees,
      ...matchedContacts,
      ...matchedOpps,
    ];
  }, [
    query,
    companies,
    contacts,
    opportunities,
    employees,
    companyMap,
    onOpenCompany,
    onOpenEmployee,
    onOpenComposer,
    onNavigateTab,
  ]);

  if (!open) return null;

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(allItems.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && allItems[activeIdx]) {
      e.preventDefault();
      allItems[activeIdx].run();
      onClose();
    }
  }

  return (
    <div className="overlay cmd-overlay" onClick={onClose}>
      <div
        className="cmd-palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-label="Global Tools & Command Palette"
      >
        <div className="cmd-head">
          <Search size={16} style={{ color: 'var(--blue)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            className="cmd-input"
            placeholder="Search tools, companies, employees, contacts, or opps… (e.g. resume, score, coach)"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
          />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="cmd-list">
          {allItems.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
              No matching tools, companies, employees, contacts, or opportunities.
            </div>
          ) : (
            (['Tools', 'Companies', 'Employees', 'Contacts', 'Opportunities'] as const).map((group) => {
              const groupItems = allItems
                .map((item, idx) => ({ item, idx }))
                .filter(({ item }) => item.group === group);
              if (groupItems.length === 0) return null;
              return (
                <div key={group} className="cmd-group">
                  <div className="cmd-group-label">{group}</div>
                  {groupItems.map(({ item, idx }) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`cmd-item ${idx === activeIdx ? 'active' : ''}`}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => {
                        item.run();
                        onClose();
                      }}
                    >
                      <span className="cmd-item-icon">{renderIcon(item.icon)}</span>
                      <span className="cmd-item-text">
                        <span className="cmd-item-title">{item.title}</span>
                        <span className="cmd-item-sub">{item.subtitle}</span>
                      </span>
                      {item.badge && <span className="pill">{item.badge}</span>}
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </div>

        <div className="cmd-foot mono">
          <span>↑↓ Navigate</span>
          <span>↵ Open</span>
          <span>Esc Close</span>
          <span style={{ marginLeft: 'auto' }}>ACES Tools &amp; Search</span>
        </div>
      </div>
    </div>
  );
}
