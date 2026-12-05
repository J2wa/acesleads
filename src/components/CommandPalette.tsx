'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  User,
  Wrench,
  X,
} from 'lucide-react';
import { formatCurrency, STAGE_LABEL_MAP } from '@/lib/constants';
import type {
  Company,
  CompanyDrawerToolTab,
  Contact,
  Opportunity,
} from '@/lib/types';

export interface CommandPaletteAction {
  id: string;
  group: 'Tools' | 'Companies' | 'Contacts' | 'Opportunities';
  title: string;
  subtitle: string;
  badge?: string;
  icon: 'tool' | 'company' | 'contact' | 'opp' | 'scorer' | 'coach' | 'research' | 'reply' | 'sequence' | 'email' | 'radar';
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  companies: Company[];
  contacts: Contact[];
  opportunities: Opportunity[];
  onOpenCompany: (companyId: string, toolTab?: CompanyDrawerToolTab) => void;
  onOpenComposer: (companyId?: string, opportunityId?: string) => void;
  onNavigateTab: (tab: 'my-work' | 'dashboard' | 'pipeline' | 'companies' | 'company-profile' | 'contacts' | 'inbox' | 'outreach' | 'partners' | 'discovery' | 'templates' | 'settings') => void;
}

function renderIcon(icon: CommandPaletteAction['icon']) {
  switch (icon) {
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
    case 'company':
      return <Building2 size={14} />;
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
  onOpenCompany,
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
        title: 'Tool: Draft Outreach Email (Gmail + Gemini 4)',
        subtitle: 'Open the outreach composer to generate a team-addressed pitch & open in Gmail',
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
        subtitle: 'Jump to Outreach History to classify a prospect reply & draft a Gmail response',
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
        subtitle: 'Open My Work to track and launch next sequence touches in Gmail',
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
    ];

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

    return [...matchedTools, ...matchedCompanies, ...matchedContacts, ...matchedOpps];
  }, [query, companies, contacts, opportunities, companyMap, onOpenCompany, onOpenComposer, onNavigateTab]);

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
            placeholder="Search tools, companies, contacts, or opportunities… (e.g. score, coach, research)"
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
              No matching tools, companies, contacts, or opportunities.
            </div>
          ) : (
            (['Tools', 'Companies', 'Contacts', 'Opportunities'] as const).map((group) => {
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
