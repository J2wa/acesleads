'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Award,
  Check,
  Copy,
  Download,
  Eye,
  Layers,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { formatShortDate } from '@/lib/constants';
import { RESUME_DESIGN_TEMPLATES } from '@/lib/project-resume-engine';
import {
  openPrintableTeamCv,
  openTeamCvPdfPreviewTab,
} from '@/lib/team-cv-pdf';
import {
  buildTeamCvFilename,
  renderTeamCvDraft,
  TEAM_CV_FORMATS,
  TEAM_CV_POD_ROLES,
  TEAM_CV_PRESETS,
  type TeamCvPreset,
} from '@/lib/team-cv-utils';
import type {
  AcesCompanyProfile,
  Company,
  EmployeeRecord,
  ResumeDesignTemplate,
  ResumeProject,
  TeamCvFormat,
  TeamCvPodRole,
  TeamCvRecord,
  TeamMember,
} from '@/lib/types';

interface TeamCvViewProps {
  teamCvs: TeamCvRecord[];
  projects: ResumeProject[];
  employees: EmployeeRecord[];
  team: TeamMember[];
  companies: Company[];
  acesProfile: AcesCompanyProfile;
  hasGeminiKey: boolean;
  initialProjectId?: string;
  onRefreshWorkspace: () => Promise<void>;
  onOpenEmployee: (employeeId: string) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

type DraftTeamCvPayload = Omit<TeamCvRecord, 'id' | 'created_at' | 'updated_at'>;

interface MemberSelectionState {
  selected: boolean;
  podRole: TeamCvPodRole;
  proposedTitle: string;
  allocation: string;
}

function renderInlineMd(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) parts.push(text.slice(lastIdx, match.index));
    if (match[1] !== undefined) parts.push(<strong key={`b-${keyIdx++}`}>{match[1]}</strong>);
    else if (match[2] !== undefined) {
      parts.push(
        <code key={`c-${keyIdx++}`} className="mono">
          {match[2]}
        </code>
      );
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < text.length) parts.push(text.slice(lastIdx));
  return parts.length > 0 ? parts : [text];
}

function TeamMarkdownSheet({ markdown }: { markdown: string }) {
  const elements = useMemo(() => {
    const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
    const nodes: React.ReactNode[] = [];
    let bullets: string[] = [];
    let k = 0;

    const flush = () => {
      if (bullets.length === 0) return;
      const items = [...bullets];
      bullets = [];
      nodes.push(
        <ul key={`ul-${k++}`} className="pdf-sheet-list" style={{ margin: '4px 0 10px', paddingLeft: 20 }}>
          {items.map((it, idx) => (
            <li key={idx} style={{ fontSize: 13, marginBottom: 4, color: 'var(--ink)' }}>
              {renderInlineMd(it)}
            </li>
          ))}
        </ul>
      );
    };

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        flush();
        continue;
      }
      if (line.startsWith('## ')) {
        flush();
        nodes.push(
          <h3
            key={`h2-${k++}`}
            style={{
              margin: '16px 0 6px',
              fontSize: 12.5,
              textTransform: 'uppercase',
              letterSpacing: '0.07em',
              color: 'var(--blue)',
              borderBottom: '1px solid var(--line)',
              paddingBottom: 4,
            }}
          >
            {renderInlineMd(line.slice(3))}
          </h3>
        );
      } else if (line.startsWith('### ') || line.startsWith('# ')) {
        flush();
        nodes.push(
          <h4 key={`h3-${k++}`} style={{ margin: '12px 0 4px', fontSize: 14, color: 'var(--ink)' }}>
            {renderInlineMd(line.replace(/^#+\s+/, ''))}
          </h4>
        );
      } else if (/^[-*•]\s+/.test(line)) {
        bullets.push(line.replace(/^[-*•]\s+/, ''));
      } else {
        flush();
        nodes.push(
          <p key={`p-${k++}`} style={{ margin: '4px 0 8px', fontSize: 13, lineHeight: 1.5, color: 'var(--ink)' }}>
            {renderInlineMd(line)}
          </p>
        );
      }
    }
    flush();
    return nodes;
  }, [markdown]);

  return <div>{elements}</div>;
}

export default function TeamCvView({
  teamCvs,
  projects,
  employees,
  team,
  companies,
  acesProfile,
  hasGeminiKey,
  initialProjectId,
  onRefreshWorkspace,
  onOpenEmployee,
  onToast,
}: TeamCvViewProps) {
  const initialProject = useMemo(
    () => (initialProjectId ? projects.find((p) => p.id === initialProjectId) || null : null),
    [initialProjectId, projects]
  );

  const [selectedId, setSelectedId] = useState<string>(teamCvs[0]?.id || '');
  const [listSearch, setListSearch] = useState('');
  const [builderOpen, setBuilderOpen] = useState<boolean>(
    Boolean(initialProjectId) || teamCvs.length === 0
  );
  const [builderStep, setBuilderStep] = useState<'configure' | 'preview'>('configure');

  // Builder Form State
  const [presetId, setPresetId] = useState<TeamCvPreset['id']>(TEAM_CV_PRESETS[0].id);
  const [projectId, setProjectId] = useState<string>(initialProject?.id || '');
  const [companyId, setCompanyId] = useState<string>(initialProject?.client_company_id || '');
  const [clientName, setClientName] = useState<string>(initialProject?.client_name || '');
  const [title, setTitle] = useState<string>(
    initialProject ? `${initialProject.name} — ACES Team Pod CV` : ''
  );
  const [submissionHeader, setSubmissionHeader] = useState<string>(
    TEAM_CV_PRESETS[0].submission_header
  );
  const [format, setFormat] = useState<TeamCvFormat>(TEAM_CV_PRESETS[0].default_format);
  const [designTemplate, setDesignTemplate] = useState<ResumeDesignTemplate>('cobalt_executive');
  const [anonymized, setAnonymized] = useState<boolean>(TEAM_CV_PRESETS[0].anonymized);
  const [includeAcesOverview, setIncludeAcesOverview] = useState<boolean>(true);
  const [includeQaMethodology, setIncludeQaMethodology] = useState<boolean>(true);
  const [includeContactDetails, setIncludeContactDetails] = useState<boolean>(true);
  const [useGemini, setUseGemini] = useState<boolean>(hasGeminiKey);
  const [customPrompt, setCustomPrompt] = useState<string>(TEAM_CV_PRESETS[0].prompt);
  const [jobBrief, setJobBrief] = useState('');
  const [sharedQualifications, setSharedQualifications] = useState('');

  // Member Selection State
  const [rosterSearch, setRosterSearch] = useState('');
  const [includeInternalTeam, setIncludeInternalTeam] = useState(true);
  const [memberSelections, setMemberSelections] = useState<Record<string, MemberSelectionState>>(() => {
    const map: Record<string, MemberSelectionState> = {};
    if (initialProject?.assigned_employee_ids?.length) {
      for (const empId of initialProject.assigned_employee_ids) {
        const emp = employees.find((e) => e.id === empId);
        if (emp) {
          map[`emp:${emp.id}`] = {
            selected: true,
            podRole: 'Core Specialist',
            proposedTitle: '',
            allocation: '',
          };
        }
      }
    }
    return map;
  });

  // Preview Draft State
  const [buildingPreview, setBuildingPreview] = useState(false);
  const [savingPacket, setSavingPacket] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewDraft, setPreviewDraft] = useState<DraftTeamCvPayload | null>(null);
  const [generationEngine, setGenerationEngine] = useState<'gemini' | 'deterministic'>('deterministic');
  const [previewTab, setPreviewTab] = useState<'sheet' | 'markdown'>('sheet');
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [markdownEdited, setMarkdownEdited] = useState(false);

  const filteredSavedList = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return teamCvs;
    return teamCvs.filter((t) =>
      `${t.title} ${t.project_name} ${t.client_name || ''} ${t.format}`
        .toLowerCase()
        .includes(q)
    );
  }, [teamCvs, listSearch]);

  const activeSaved = useMemo(
    () => teamCvs.find((t) => t.id === selectedId) || filteredSavedList[0] || teamCvs[0] || null,
    [teamCvs, filteredSavedList, selectedId]
  );

  const selectedCount = useMemo(
    () => Object.values(memberSelections).filter((v) => v.selected).length,
    [memberSelections]
  );

  const combinedCandidates = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    const rows: Array<{
      key: string;
      source: 'employee' | 'team_member';
      id: string;
      name: string;
      subtitle: string;
      domain: string;
      languagesText: string;
      skillsText: string;
      defaultRole: TeamCvPodRole;
      defaultTitle: string;
    }> = [];

    if (includeInternalTeam) {
      for (const tm of team) {
        if (!tm.active) continue;
        rows.push({
          key: `tm:${tm.id}`,
          source: 'team_member',
          id: tm.id,
          name: tm.full_name,
          subtitle: `ACES Internal · ${tm.title || tm.role}`,
          domain: 'Leadership & QA',
          languagesText: 'Management / Supervision',
          skillsText: tm.title || tm.role,
          defaultRole: tm.role === 'admin' ? 'Project Lead' : 'QA Adjudicator',
          defaultTitle: tm.title || 'ACES Project Lead',
        });
      }
    }

    for (const emp of employees) {
      rows.push({
        key: `emp:${emp.id}`,
        source: 'employee',
        id: emp.id,
        name: emp.preferred_resume_name || emp.full_name,
        subtitle: emp.role_title || emp.email || 'Specialist',
        domain: emp.domain || 'General',
        languagesText:
          (emp.languages || []).map((l) => `${l.language} (${l.proficiency})`).join(', ') || 'None',
        skillsText: emp.skills.slice(0, 5).join(', ') || 'None',
        defaultRole: 'Core Specialist',
        defaultTitle: emp.role_title || emp.domain || 'Specialist',
      });
    }

    if (!q) return rows;
    return rows.filter((r) =>
      `${r.name} ${r.subtitle} ${r.domain} ${r.languagesText} ${r.skillsText}`
        .toLowerCase()
        .includes(q)
    );
  }, [team, employees, includeInternalTeam, rosterSearch]);

  const rolePlans = new Map(
    previewDraft?.members.filter((member) => member.role_plan).map((member) => [
      member.pod_role,
      member.role_plan!,
    ])
  );
  const membersWithRequirements = previewDraft?.members.filter(
    (member) => member.role_plan?.required_qualifications.length
  ) || [];
  const confirmedCount = membersWithRequirements.filter((member) => member.role_qualifications_confirmed).length;

  function openNewBuilder(targetProjId?: string) {
    const proj = targetProjId ? projects.find((p) => p.id === targetProjId) || null : null;
    setProjectId(proj?.id || '');
    setCompanyId(proj?.client_company_id || '');
    setClientName(proj?.client_name || '');
    setTitle(proj ? `${proj.name} — ACES Team Pod CV` : '');
    setJobBrief('');
    setSharedQualifications('');
    setMemberSelections({});
    if (proj?.assigned_employee_ids.length) loadProjectAssignedStaff(proj.id);
    setPreviewDraft(null);
    setBuilderStep('configure');
    setBuilderOpen(true);
  }

  function applyPreset(id: TeamCvPreset['id']) {
    const p = TEAM_CV_PRESETS.find((x) => x.id === id) || TEAM_CV_PRESETS[0];
    setPresetId(p.id);
    setFormat(p.default_format);
    setAnonymized(p.anonymized);
    setSubmissionHeader(p.submission_header);
    setIncludeAcesOverview(p.include_aces_overview);
    setIncludeQaMethodology(p.include_qa_methodology);
    setCustomPrompt(p.prompt);
  }

  function loadProjectAssignedStaff(projIdToUse: string) {
    const proj = projects.find((p) => p.id === projIdToUse);
    if (!proj) return;
    const assignedIds = proj.assigned_employee_ids || [];
    if (assignedIds.length === 0) {
      onToast('No assigned employees saved on this project yet — check members manually below.', true);
      return;
    }
    setMemberSelections((prev) => {
      const next = { ...prev };
      for (const empId of assignedIds) {
        const emp = employees.find((e) => e.id === empId);
        if (!emp) continue;
        next[`emp:${emp.id}`] = {
          selected: true,
          podRole: prev[`emp:${emp.id}`]?.podRole || 'Core Specialist',
          proposedTitle: prev[`emp:${emp.id}`]?.proposedTitle || '',
          allocation: prev[`emp:${emp.id}`]?.allocation || '',
        };
      }
      return next;
    });
    onToast(`Loaded ${assignedIds.length} assigned specialist(s) from ${proj.name}.`);
  }

  function toggleMember(cand: (typeof combinedCandidates)[number]) {
    setMemberSelections((prev) => {
      const existing = prev[cand.key];
      const nextSelected = !(existing?.selected);
      return {
        ...prev,
        [cand.key]: {
          selected: nextSelected,
          podRole: existing?.podRole || cand.defaultRole,
          proposedTitle: existing?.proposedTitle || '',
          allocation: existing?.allocation || '',
        },
      };
    });
  }

  function selectVisibleMembers() {
    setMemberSelections((prev) => {
      const next = { ...prev };
      for (const candidate of combinedCandidates) {
        const existing = prev[candidate.key];
        next[candidate.key] = {
          selected: true,
          podRole: existing?.podRole || candidate.defaultRole,
          proposedTitle: existing?.proposedTitle || '',
          allocation: existing?.allocation || '',
        };
      }
      return next;
    });
  }

  function updateMemberSelection(key: string, patch: Partial<MemberSelectionState>) {
    setMemberSelections((prev) => {
      const curr = prev[key] || {
        selected: true,
        podRole: 'Core Specialist' as TeamCvPodRole,
        proposedTitle: '',
        allocation: '',
      };
      return { ...prev, [key]: { ...curr, ...patch } };
    });
  }

  function loadSavedIntoBuilder(saved: TeamCvRecord) {
    setProjectId(saved.project_id || '');
    setCompanyId(saved.client_company_id || '');
    setClientName(saved.client_name || '');
    setTitle(saved.title);
    setSubmissionHeader(saved.submission_header);
    setFormat(saved.format);
    setDesignTemplate(saved.design_template);
    setAnonymized(saved.anonymized);
    setIncludeAcesOverview(saved.include_aces_overview);
    setIncludeQaMethodology(saved.include_qa_methodology);
    setIncludeContactDetails(saved.include_contact_details);
    setCustomPrompt(saved.custom_prompt || '');
    setJobBrief(saved.job_brief || '');
    setSharedQualifications(saved.shared_qualifications_text || '');
    setMarkdownEdited(saved.team_cv_markdown !== renderTeamCvDraft(saved, acesProfile).team_cv_markdown);

    const nextMap: Record<string, MemberSelectionState> = {};
    for (const m of saved.members) {
      nextMap[m.member_key] = {
        selected: true,
        podRole: m.pod_role,
        proposedTitle: m.proposed_title_override || (m.role_plan ? '' : m.proposed_title),
        allocation: m.allocation || '',
      };
    }
    setMemberSelections(nextMap);
    setPreviewDraft({
      title: saved.title,
      project_id: saved.project_id,
      project_name: saved.project_name,
      client_company_id: saved.client_company_id,
      client_name: saved.client_name,
      submission_header: saved.submission_header,
      format: saved.format,
      design_template: saved.design_template,
      anonymized: saved.anonymized,
      include_aces_overview: saved.include_aces_overview,
      include_qa_methodology: saved.include_qa_methodology,
      include_contact_details: saved.include_contact_details,
      custom_prompt: saved.custom_prompt,
      job_brief: saved.job_brief,
      job_brief_analyzed: saved.job_brief_analyzed,
      shared_qualifications_text: saved.shared_qualifications_text,
      executive_summary: saved.executive_summary,
      delivery_approach: saved.delivery_approach,
      team_cv_markdown: saved.team_cv_markdown,
      members: saved.members,
      coverage_summary: saved.coverage_summary,
      filename: buildTeamCvFilename(saved.title, saved.client_name, saved.version + 1),
      version: saved.version + 1,
    });
    setBuilderStep('preview');
    setBuilderOpen(true);
  }

  async function handleBuildPreview() {
    const selectedEntries = Object.entries(memberSelections)
      .filter(([, st]) => st.selected)
      .map(([key, st]) => {
        const [prefix, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
        return {
          member_key: key,
          source: (prefix === 'tm' ? 'team_member' : 'employee') as 'employee' | 'team_member',
          id,
          pod_role: st.podRole,
          proposed_title: st.proposedTitle,
          allocation: st.allocation,
        };
      });

    if (selectedEntries.length === 0) {
      onToast('Select at least one employee or ACES team member.', true);
      return;
    }

    setBuildingPreview(true);
    try {
      const res = await fetch('/api/team-cvs/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || undefined,
          project_id: projectId || null,
          client_company_id: companyId || null,
          client_name: clientName.trim() || undefined,
          submission_header: submissionHeader.trim() || undefined,
          format,
          design_template: designTemplate,
          anonymized: anonymized || format === 'blind_roster',
          include_aces_overview: includeAcesOverview,
          include_qa_methodology: includeQaMethodology,
          include_contact_details: anonymized || format === 'blind_roster' ? false : includeContactDetails,
          custom_prompt: customPrompt.trim(),
          job_brief: jobBrief.trim(),
          shared_qualifications_text: sharedQualifications.trim(),
          members: selectedEntries,
          use_gemini: hasGeminiKey && useGemini,
        }),
      });
      const json = (await res.json()) as {
        draft?: DraftTeamCvPayload;
        generation_engine?: 'gemini' | 'deterministic';
        error?: string;
      };
      if (!res.ok || !json.draft) {
        throw new Error(json.error || `Failed to generate Team CV preview (HTTP ${res.status})`);
      }
      setMarkdownEdited(false);
      setPreviewDraft(json.draft);
      setGenerationEngine(json.generation_engine || 'deterministic');
      setBuilderStep('preview');
      onToast(
        `Built Team CV draft with ${json.draft.members.length} member(s) (${
          json.generation_engine === 'gemini' ? 'Gemini AI synthesis' : 'Grounded builder'
        }).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Preview failed.', true);
    } finally {
      setBuildingPreview(false);
    }
  }

  function setRoleQualificationsConfirmed(confirmed: boolean) {
    setPreviewDraft((draft) => {
      if (!draft) return draft;
      const members = draft.members.map((member) => ({
        ...member,
        role_qualifications_confirmed: confirmed && Boolean(member.role_plan?.required_qualifications.length),
      }));
      return renderTeamCvDraft({ ...draft, members }, acesProfile);
    });
  }

  async function handleSaveTeamCv() {
    if (!previewDraft) return;
    if (!previewDraft.title.trim() || !previewDraft.team_cv_markdown.trim()) {
      onToast('Title and CV body are required.', true);
      return;
    }
    setSavingPacket(true);
    try {
      const res = await fetch('/api/team-cvs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(previewDraft),
      });
      const json = (await res.json()) as { teamCv?: TeamCvRecord; error?: string };
      if (!res.ok || !json.teamCv) {
        throw new Error(json.error || `Save failed (HTTP ${res.status})`);
      }
      await onRefreshWorkspace();
      setSelectedId(json.teamCv.id);
      setBuilderOpen(false);
      onToast(`Saved "${json.teamCv.title}" (v${json.teamCv.version}). PDF & Bundle ZIP ready.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save Team CV packet.', true);
    } finally {
      setSavingPacket(false);
    }
  }

  async function handleDeleteSaved(cv: TeamCvRecord) {
    if (!confirm(`Delete saved Team CV packet "${cv.title}" (v${cv.version})?`)) return;
    setDeletingId(cv.id);
    try {
      const res = await fetch(`/api/team-cvs/${cv.id}`, { method: 'DELETE' });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Delete failed.');
      await onRefreshWorkspace();
      if (selectedId === cv.id) {
        setSelectedId('');
      }
      onToast(`Deleted "${cv.title}".`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not delete Team CV.', true);
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCopyMarkdown(md: string) {
    if (!md.trim()) return;
    try {
      await navigator.clipboard.writeText(md);
      setCopiedFlag(true);
      window.setTimeout(() => setCopiedFlag(false), 2200);
      onToast('Copied Team CV Markdown to clipboard.');
    } catch {
      onToast('Clipboard permission denied in this browser.', true);
    }
  }

  const orgContactString = [acesProfile.contact_email, acesProfile.website, acesProfile.hq_location]
    .filter(Boolean)
    .join('  |  ');

  return (
    <div>
      {/* Header */}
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
            <span className="kicker-muted">POD &amp; PROJECT CREDENTIALS /</span> ACES TEAM CV CREATOR
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Team &amp; ACES Project <span className="serif">CV studio.</span>
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>
            Unite ACES Intelligence credentials, delivery leads, and verified specialists into a
            client-ready Pod Proposal, Staffing Dossier, or Blind Roster with instant PDF &amp;
            combined ZIP bundle exports.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openNewBuilder()}
          >
            <Plus size={15} /> New Team CV Packet
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="kpi-grid-4" style={{ marginBottom: 16 }}>
        <div className="kpi-card">
          <div className="kpi-label">Saved Team CVs</div>
          <div className="kpi-value mono">{teamCvs.length}</div>
          <div className="kpi-sub">Client-ready pods &amp; dossiers</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Talent Bench Pool</div>
          <div className="kpi-value mono">{employees.length}</div>
          <div className="kpi-sub">
            +{team.filter((t) => t.active).length} internal ACES team lead(s)
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">ACES Projects Linked</div>
          <div className="kpi-value mono">{projects.length}</div>
          <div className="kpi-sub">Requirements &amp; gap auditing</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Blind / NDA Rosters</div>
          <div className="kpi-value mono" style={{ color: 'var(--blue)' }}>
            {teamCvs.filter((t) => t.anonymized || t.format === 'blind_roster').length}
          </div>
          <div className="kpi-sub">Anonymized resource-code CVs</div>
        </div>
      </section>

      {/* Main Two-Column Studio */}
      <div className="projects-layout-grid">
        {/* Left Rail: Saved Team CV Packets */}
        <aside className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kicker">SAVED TEAM CVs ({filteredSavedList.length})</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => openNewBuilder()}
            >
              <Plus size={13} /> New
            </button>
          </div>

          <div className="search-input-wrap">
            <Search size={14} className="search-icon" />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Filter Team CVs…"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {filteredSavedList.map((cv) => {
              const isSelected = !builderOpen && activeSaved?.id === cv.id;
              return (
                <button
                  key={cv.id}
                  type="button"
                  className={`project-list-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedId(cv.id);
                    setBuilderOpen(false);
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                    <strong style={{ fontSize: 13.5, textAlign: 'left', color: 'var(--ink)' }}>
                      {cv.title}
                    </strong>
                    <span className="pill pill-blue mono">v{cv.version}</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'left' }}>
                    {cv.project_name}
                    {cv.client_name ? ` · ${cv.client_name}` : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                    <span className="pill pill-muted" style={{ fontSize: 10.5 }}>
                      {TEAM_CV_FORMATS.find((f) => f.id === cv.format)?.label || cv.format}
                    </span>
                    <span className="pill pill-muted mono" style={{ fontSize: 10.5 }}>
                      {cv.members.length} members
                    </span>
                    {(cv.anonymized || cv.format === 'blind_roster') && (
                      <span className="pill pill-warn" style={{ fontSize: 10.5 }}>
                        Blind NDA
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
            {filteredSavedList.length === 0 && (
              <div className="empty-state" style={{ padding: 18 }}>
                <p style={{ margin: 0, fontSize: 12.5 }}>
                  No saved Team CVs yet. Create one using the builder on the right.
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Right Detail / Builder Workspace */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {builderOpen || !activeSaved ? (
            <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="kicker">ACES TEAM / PROJECT CV BUILDER</span>
                    <span className={`pill ${builderStep === 'configure' ? 'pill-blue' : 'pill-muted'}`}>
                      1. Pod &amp; Roster
                    </span>
                    <span className={`pill ${builderStep === 'preview' ? 'pill-blue' : 'pill-muted'}`}>
                      2. Preview, Audit &amp; Save
                    </span>
                  </div>
                  <h3 className="card-title" style={{ marginTop: 4 }}>
                    {builderStep === 'configure'
                      ? 'Configure Project Pod & Select Team Members'
                      : `Preview & Edit Team CV (${previewDraft?.members.length || 0} members)`}
                  </h3>
                </div>
                {activeSaved && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setBuilderOpen(false)}
                  >
                    View Saved Packet
                  </button>
                )}
              </div>

              {builderStep === 'configure' && (
                <>
                  {/* Presets & Context */}
                  <div className="ai-form-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <strong style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Award size={14} /> Packet Format &amp; ACES Context
                      </strong>
                      <select
                        className="select"
                        aria-label="Team CV Preset"
                        style={{ width: 'auto', minWidth: 230, fontSize: 12 }}
                        value={presetId}
                        onChange={(e) => applyPreset(e.target.value as TeamCvPreset['id'])}
                      >
                        {TEAM_CV_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>
                            Preset: {p.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid-2" style={{ gap: 10 }}>
                      <div className="field" style={{ margin: 0 }}>
                        <label className="label" style={{ fontSize: 11.5 }}>
                          Target ACES Project (Optional — enables skill/language gap audit)
                        </label>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <select
                            className="select"
                            style={{ flex: 1 }}
                            value={projectId}
                            onChange={(e) => {
                              const nextProjId = e.target.value;
                              setProjectId(nextProjId);
                              const proj = projects.find((p) => p.id === nextProjId);
                              if (proj) {
                                if (!title.trim()) setTitle(`${proj.name} — ACES Team Pod CV`);
                                if (!clientName.trim() && proj.client_name) setClientName(proj.client_name);
                                if (proj.client_company_id) setCompanyId(proj.client_company_id);
                              }
                            }}
                          >
                            <option value="">— Custom / Standalone Pod —</option>
                            {projects.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.target_role})
                              </option>
                            ))}
                          </select>
                          {projectId && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => loadProjectAssignedStaff(projectId)}
                              title="Select all employees already assigned to this project"
                            >
                              Load Staff
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid-2" style={{ gap: 8 }}>
                        <div className="field" style={{ margin: 0 }}>
                          <label className="label" style={{ fontSize: 11.5 }}>CRM Company</label>
                          <select
                            className="select"
                            value={companyId}
                            onChange={(e) => {
                              setCompanyId(e.target.value);
                              const comp = companies.find((c) => c.id === e.target.value);
                              if (comp && !clientName.trim()) setClientName(comp.name);
                            }}
                          >
                            <option value="">— Optional —</option>
                            {companies.map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                        <div className="field" style={{ margin: 0 }}>
                          <label className="label" style={{ fontSize: 11.5 }}>Client Label</label>
                          <input
                            className="input"
                            placeholder="e.g. VerboLabs / Speech AI Partner"
                            value={clientName}
                            onChange={(e) => setClientName(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid-2" style={{ gap: 10 }}>
                      <div className="field" style={{ margin: 0 }}>
                        <label className="label" style={{ fontSize: 11.5 }}>Team CV Packet Title</label>
                        <input
                          className="input"
                          placeholder="e.g. VerboLabs Filipino Localization Pod CV"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                        />
                      </div>
                      <div className="field" style={{ margin: 0 }}>
                        <label className="label" style={{ fontSize: 11.5 }}>Submission Header</label>
                        <input
                          className="input"
                          placeholder="Submitted by ACES Intelligence"
                          value={submissionHeader}
                          onChange={(e) => setSubmissionHeader(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="grid-2" style={{ gap: 10 }}>
                      <div className="field" style={{ margin: 0 }}>
                        <label className="label" style={{ fontSize: 11.5 }}>Team CV Format</label>
                        <select
                          className="select"
                          value={format}
                          onChange={(e) => {
                            const f = e.target.value as TeamCvFormat;
                            setFormat(f);
                            if (f === 'blind_roster') setAnonymized(true);
                          }}
                        >
                          {TEAM_CV_FORMATS.map((f) => (
                            <option key={f.id} value={f.id}>{f.label}</option>
                          ))}
                        </select>
                      </div>
                      <div className="field" style={{ margin: 0 }}>
                        <label className="label" style={{ fontSize: 11.5 }}>PDF Visual Theme</label>
                        <select
                          className="select"
                          value={designTemplate}
                          onChange={(e) => setDesignTemplate(e.target.value as ResumeDesignTemplate)}
                        >
                          {RESUME_DESIGN_TEMPLATES.map((t) => (
                            <option key={t.id} value={t.id}>{t.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={anonymized || format === 'blind_roster'}
                          onChange={(e) => setAnonymized(e.target.checked)}
                        />
                        <span><strong>Blind / Anonymized Roster</strong> (Resource Codes only)</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={includeAcesOverview}
                          onChange={(e) => setIncludeAcesOverview(e.target.checked)}
                        />
                        <span>Include ACES Profile</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={includeQaMethodology}
                          onChange={(e) => setIncludeQaMethodology(e.target.checked)}
                        />
                        <span>Include Delivery &amp; QA Method</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={!anonymized && format !== 'blind_roster' && includeContactDetails}
                          disabled={anonymized || format === 'blind_roster'}
                          onChange={(e) => setIncludeContactDetails(e.target.checked)}
                        />
                        <span>Approved Contacts</span>
                      </label>
                      {hasGeminiKey && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                          <input
                            type="checkbox"
                            checked={useGemini}
                            onChange={(e) => setUseGemini(e.target.checked)}
                          />
                          <span>
                            <Sparkles size={12} style={{ verticalAlign: '-2px' }} /> <strong>Gemini Synthesis</strong> (job roles, requirements &amp; CV writing)
                          </span>
                        </label>
                      )}
                    </div>

                    <div className="field" style={{ margin: 0 }}>
                      <label className="label" htmlFor="team-cv-job-brief">Job description or prompt</label>
                      <textarea
                        id="team-cv-job-brief"
                        className="textarea"
                        rows={6}
                        placeholder="Paste the job posting, including its required qualifications and responsibilities."
                        value={jobBrief}
                        onChange={(e) => setJobBrief(e.target.value)}
                      />
                      {jobBrief.trim() && (!hasGeminiKey || !useGemini) && (
                        <span className="muted" style={{ fontSize: 12 }}>
                          Enable Gemini Synthesis with a configured key to extract roles and requirements from this prompt.
                        </span>
                      )}
                    </div>
                    <div className="field" style={{ margin: 0 }}>
                      <label className="label" htmlFor="team-cv-shared-qualifications">Confirmed qualifications for everyone selected</label>
                      <textarea
                        id="team-cv-shared-qualifications"
                        className="textarea"
                        rows={3}
                        placeholder={'Native Tagalog and C2 English\n3–5 years of English-to-Filipino proofreading and copywriting\nContributed to ACES multilingual translation and transcription projects'}
                        value={sharedQualifications}
                        onChange={(e) => setSharedQualifications(e.target.value)}
                      />
                      <span className="muted" style={{ fontSize: 12 }}>
                        Enter one fact per line. Each fact appears on every selected member’s CV, including members with an older or empty CV.
                      </span>
                    </div>
                    <div className="field" style={{ margin: 0 }}>
                      <label className="label" style={{ fontSize: 11.5 }}>
                        Optional writing instructions
                      </label>
                      <textarea
                        className="textarea"
                        style={{ minHeight: 74, fontSize: 12.5 }}
                        placeholder="Describe what the client is evaluating or specific angles to emphasize..."
                        value={customPrompt}
                        onChange={(e) => setCustomPrompt(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Roster Selection Table */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: '1 1 300px' }}>
                      <div className="search-input-wrap" style={{ flex: '1 1 220px' }}>
                        <Search size={14} className="search-icon" />
                        <input
                          className="input"
                          style={{ paddingLeft: 32 }}
                          placeholder="Filter specialists or ACES leads…"
                          value={rosterSearch}
                          onChange={(e) => setRosterSearch(e.target.value)}
                        />
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                        <input
                          type="checkbox"
                          checked={includeInternalTeam}
                          onChange={(e) => setIncludeInternalTeam(e.target.checked)}
                        />
                        <span>Show ACES Internal Leads</span>
                      </label>
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <span className="pill pill-blue">{selectedCount} selected for Team CV</span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={!combinedCandidates.some((candidate) => !memberSelections[candidate.key]?.selected)}
                        onClick={selectVisibleMembers}
                      >
                        Select all shown ({combinedCandidates.length})
                      </button>
                      {selectedCount > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setMemberSelections({})}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="card">
                    <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                      <table className="data-table" style={{ fontSize: 12.5 }}>
                        <thead>
                          <tr>
                            <th style={{ width: 34 }} />
                            <th>Member / Specialist</th>
                            <th>Pod Role</th>
                            <th>Proposed Title on Team CV</th>
                            <th>Allocation (Opt.)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {combinedCandidates.map((cand) => {
                            const sel = memberSelections[cand.key];
                            const checked = Boolean(sel?.selected);
                            return (
                              <tr
                                key={cand.key}
                                className={checked ? 'row-selected' : undefined}
                              >
                                <td>
                                  <input
                                    type="checkbox"
                                    aria-label={`Include ${cand.name}`}
                                    checked={checked}
                                    onChange={() => toggleMember(cand)}
                                  />
                                </td>
                                <td onClick={() => toggleMember(cand)} style={{ cursor: 'pointer', minWidth: 210 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                    <strong>{cand.name}</strong>
                                    {cand.source === 'team_member' && (
                                      <span className="pill pill-blue" style={{ fontSize: 10 }}>
                                        ACES Lead
                                      </span>
                                    )}
                                  </div>
                                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                    {cand.subtitle} · {cand.domain}
                                  </div>
                                  <div style={{ fontSize: 10.5, color: 'var(--muted-2)' }}>
                                    Lang: {cand.languagesText}
                                  </div>
                                </td>
                                <td>
                                  <select
                                    className="select"
                                    style={{ fontSize: 11.5, padding: '4px 8px', minWidth: 140 }}
                                    value={sel?.podRole || cand.defaultRole}
                                    onChange={(e) =>
                                      updateMemberSelection(cand.key, {
                                        selected: true,
                                        podRole: e.target.value as TeamCvPodRole,
                                        proposedTitle: sel?.proposedTitle || '',
                                      })
                                    }
                                  >
                                    {TEAM_CV_POD_ROLES.map((r) => (
                                      <option key={r} value={r}>{r}</option>
                                    ))}
                                  </select>
                                </td>
                                <td>
                                  <input
                                    className="input"
                                    style={{ fontSize: 12, padding: '5px 8px', minWidth: 170 }}
                                    value={sel?.proposedTitle || ''}
                                    aria-label={`Proposed title override for ${cand.name}`}
                                    placeholder={jobBrief.trim() || projectId ? 'Auto from job' : cand.defaultTitle}
                                    onChange={(e) =>
                                      updateMemberSelection(cand.key, {
                                        selected: true,
                                        podRole: sel?.podRole || cand.defaultRole,
                                        proposedTitle: e.target.value,
                                      })
                                    }
                                  />
                                </td>
                                <td>
                                  <input
                                    className="input"
                                    style={{ fontSize: 12, padding: '5px 8px', width: 120 }}
                                    placeholder="e.g. 20h/wk"
                                    value={sel?.allocation || ''}
                                    onChange={(e) =>
                                      updateMemberSelection(cand.key, {
                                        selected: true,
                                        podRole: sel?.podRole || cand.defaultRole,
                                        proposedTitle: sel?.proposedTitle || '',
                                        allocation: e.target.value,
                                      })
                                    }
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={buildingPreview || selectedCount === 0}
                      onClick={handleBuildPreview}
                    >
                      {buildingPreview ? (
                        <>
                          <RefreshCw size={14} className="spin" /> Building Team CV Draft…
                        </>
                      ) : (
                        <>
                          <Layers size={14} /> Generate Team CV Preview ({selectedCount}) →
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}

              {/* Builder Step 2: Preview, Coverage Gap Audit & Edit */}
              {builderStep === 'preview' && previewDraft && (
                <>
                  {/* Collective Coverage Bar */}
                  <div className="ai-form-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <strong style={{ fontSize: 13 }}>
                        Collective Pod Coverage ({previewDraft.coverage_summary.total_members} members:{' '}
                        {previewDraft.coverage_summary.lead_count} Lead/QA ·{' '}
                        {previewDraft.coverage_summary.specialist_count} Specialist)
                      </strong>
                      <span className="pill pill-muted">
                        Engine: {generationEngine === 'gemini' ? 'Gemini Grounded Synthesis' : 'Grounded Pod Builder'}
                      </span>
                    </div>
                    <div className="chip-group" style={{ gap: 6 }}>
                      {previewDraft.coverage_summary.language_coverage.map((l) => (
                        <span key={l.language} className="pill pill-ok" style={{ fontSize: 11 }}>
                          {l.language}: {l.member_count} ({l.highest_proficiency})
                        </span>
                      ))}
                      {previewDraft.coverage_summary.top_tools.slice(0, 6).map((t) => (
                        <span key={t} className="pill pill-blue" style={{ fontSize: 11 }}>
                          Tool: {t}
                        </span>
                      ))}
                    </div>
                  </div>

                  {previewDraft.job_brief && !previewDraft.job_brief_analyzed && (
                    <div className="banner banner-warn">
                      The job prompt couldn’t be analyzed. Return to the roster and try Gemini Synthesis again. You can still export the qualifications you entered for everyone.
                    </div>
                  )}

                  {rolePlans.size > 0 && (
                    <div className="ai-form-card" style={{ padding: 12, display: 'grid', gap: 8 }}>
                      <strong>Review qualifications by role</strong>
                      {[...rolePlans].map(([role, plan]) => (
                        <div key={role}>
                          <strong>{role} · {plan.title}</strong>
                          {plan.required_qualifications.length > 0 ? (
                            <ul style={{ margin: '4px 0', paddingLeft: 20 }}>
                              {plan.required_qualifications.map((item) => <li key={item}>{item}</li>)}
                            </ul>
                          ) : (
                            <div className="muted">No mandatory qualifications identified for this role.</div>
                          )}
                        </div>
                      ))}
                      {membersWithRequirements.length > 0 && (!previewDraft.job_brief || previewDraft.job_brief_analyzed) && (
                        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                          <input
                            type="checkbox"
                            checked={confirmedCount === membersWithRequirements.length}
                            disabled={markdownEdited}
                            onChange={(e) => setRoleQualificationsConfirmed(e.target.checked)}
                          />
                          <span>
                            I confirm each of these {membersWithRequirements.length} members meets the listed qualifications for their assigned role.
                            {confirmedCount > 0 && ` ${confirmedCount} of ${membersWithRequirements.length} confirmed.`}
                            {markdownEdited && ' To revise this confirmation, regenerate the preview before editing Markdown.'}
                          </span>
                        </label>
                      )}
                    </div>
                  )}

                  {/* Internal Coverage Gaps (not exported to client PDF) */}
                  {previewDraft.coverage_summary.coverage_gaps.length > 0 && (
                    <div className="banner banner-warn" style={{ flexDirection: 'column', gap: 4, alignItems: 'stretch' }}>
                      <strong>
                        <AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
                        Coverage notes from existing profiles
                      </strong>
                      <ul style={{ margin: 0, paddingLeft: 20, fontSize: 12 }}>
                        {previewDraft.coverage_summary.coverage_gaps.map((g, i) => (
                          <li key={i}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid-3" style={{ gap: 10 }}>
                    <div className="field" style={{ margin: 0 }}>
                      <label className="label" style={{ fontSize: 11 }}>Packet Title</label>
                      <input
                        className="input"
                        value={previewDraft.title}
                        onChange={(e) =>
                          setPreviewDraft((d) => (d ? { ...d, title: e.target.value } : d))
                        }
                      />
                    </div>
                    <div className="field" style={{ margin: 0 }}>
                      <label className="label" style={{ fontSize: 11 }}>Submission Header</label>
                      <input
                        className="input"
                        value={previewDraft.submission_header}
                        onChange={(e) =>
                          setPreviewDraft((d) =>
                            d ? { ...d, submission_header: e.target.value } : d
                          )
                        }
                      />
                    </div>
                    <div className="field" style={{ margin: 0 }}>
                      <label className="label" style={{ fontSize: 11 }}>PDF Visual Theme</label>
                      <select
                        className="select"
                        value={previewDraft.design_template}
                        onChange={(e) =>
                          setPreviewDraft((d) =>
                            d
                              ? { ...d, design_template: e.target.value as ResumeDesignTemplate }
                              : d
                          )
                        }
                      >
                        {RESUME_DESIGN_TEMPLATES.map((t) => (
                          <option key={t.id} value={t.id}>{t.label}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div className="seg" role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={previewTab === 'sheet'}
                        className={`seg-btn ${previewTab === 'sheet' ? 'active' : ''}`}
                        onClick={() => setPreviewTab('sheet')}
                      >
                        <Eye size={13} /> Formatted Sheet
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={previewTab === 'markdown'}
                        className={`seg-btn ${previewTab === 'markdown' ? 'active' : ''}`}
                        onClick={() => setPreviewTab('markdown')}
                      >
                        <Pencil size={13} /> Edit Markdown
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          openTeamCvPdfPreviewTab({
                            title: previewDraft.title,
                            projectName: previewDraft.project_name,
                            clientName: previewDraft.client_name,
                            submissionHeader: previewDraft.submission_header,
                            anonymized: previewDraft.anonymized,
                            contactLine:
                              previewDraft.include_contact_details && !previewDraft.anonymized
                                ? orgContactString
                                : '',
                            teamCvMarkdown: previewDraft.team_cv_markdown,
                            coverageSummary: previewDraft.coverage_summary,
                            designTemplate: previewDraft.design_template,
                            customFilename: previewDraft.filename,
                          })
                        }
                      >
                        <Eye size={13} /> Preview PDF
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          openPrintableTeamCv({
                            title: previewDraft.title,
                            projectName: previewDraft.project_name,
                            clientName: previewDraft.client_name,
                            submissionHeader: previewDraft.submission_header,
                            anonymized: previewDraft.anonymized,
                            teamCvMarkdown: previewDraft.team_cv_markdown,
                            coverageSummary: previewDraft.coverage_summary,
                            designTemplate: previewDraft.design_template,
                          })
                        }
                      >
                        <Printer size={13} /> Print
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleCopyMarkdown(previewDraft.team_cv_markdown)}
                      >
                        {copiedFlag ? <Check size={13} /> : <Copy size={13} />} Copy Markdown
                      </button>
                    </div>
                  </div>

                  {previewTab === 'sheet' ? (
                    <div
                      className="card card-pad"
                      style={{
                        background: '#fff',
                        borderColor: 'var(--line)',
                        maxHeight: 480,
                        overflowY: 'auto',
                      }}
                    >
                      <div style={{ marginBottom: 12, paddingBottom: 10, borderBottom: '2px solid var(--blue)' }}>
                        <div className="kicker">{previewDraft.submission_header}</div>
                        <h3 style={{ margin: '4px 0', fontSize: 19, color: 'var(--ink)' }}>
                          {previewDraft.title}
                        </h3>
                        <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                          {[
                            previewDraft.client_name,
                            previewDraft.project_name,
                            previewDraft.anonymized ? 'ANONYMIZED BLIND ROSTER' : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <TeamMarkdownSheet markdown={previewDraft.team_cv_markdown} />
                    </div>
                  ) : (
                    <textarea
                      className="textarea mono"
                      style={{ minHeight: 420, fontSize: 12 }}
                      value={previewDraft.team_cv_markdown}
                      onChange={(e) => {
                        setMarkdownEdited(true);
                        setPreviewDraft((d) => d ? { ...d, team_cv_markdown: e.target.value } : d);
                      }}
                    />
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setBuilderStep('configure')}
                    >
                      ← Back to Roster
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={savingPacket}
                      onClick={handleSaveTeamCv}
                    >
                      <Save size={14} />{' '}
                      {savingPacket ? 'Saving Packet…' : 'Save Team CV Packet'}
                    </button>
                  </div>
                </>
              )}
            </section>
          ) : (
            /* ==================== SAVED TEAM CV DETAIL VIEW ==================== */
            <>
              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="pill pill-blue mono">v{activeSaved.version}</span>
                      <span className="pill pill-muted">
                        {TEAM_CV_FORMATS.find((f) => f.id === activeSaved.format)?.label || activeSaved.format}
                      </span>
                      {(activeSaved.anonymized || activeSaved.format === 'blind_roster') && (
                        <span className="pill pill-warn">
                          <ShieldCheck size={11} /> Blind / Anonymized
                        </span>
                      )}
                      <span className="pill pill-muted">
                        {RESUME_DESIGN_TEMPLATES.find((t) => t.id === activeSaved.design_template)?.label ||
                          activeSaved.design_template}
                      </span>
                    </div>
                    <h3 style={{ margin: '8px 0 4px', fontSize: 20, color: 'var(--ink)' }}>
                      {activeSaved.title}
                    </h3>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      {activeSaved.submission_header} · Project: <strong>{activeSaved.project_name}</strong>
                      {activeSaved.client_name ? ` · Client: ${activeSaved.client_name}` : ''} · Updated{' '}
                      {formatShortDate(activeSaved.updated_at)}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <a
                      className="btn btn-primary btn-sm"
                      href={`/api/team-cvs/${activeSaved.id}/pdf`}
                      download={activeSaved.filename}
                    >
                      <Download size={13} /> Team CV PDF
                    </a>
                    <a
                      className="btn btn-secondary btn-sm"
                      href={`/api/team-cvs/${activeSaved.id}/bundle`}
                      download
                    >
                      <Archive size={13} /> Team Bundle ZIP
                    </a>
                    <a
                      className="btn btn-secondary btn-sm"
                      href={`/api/team-cvs/${activeSaved.id}/pdf?inline=1`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Eye size={13} /> Preview PDF
                    </a>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        openPrintableTeamCv({
                          title: activeSaved.title,
                          projectName: activeSaved.project_name,
                          clientName: activeSaved.client_name,
                          submissionHeader: activeSaved.submission_header,
                          anonymized: activeSaved.anonymized,
                          teamCvMarkdown: activeSaved.team_cv_markdown,
                          coverageSummary: activeSaved.coverage_summary,
                          designTemplate: activeSaved.design_template,
                        })
                      }
                    >
                      <Printer size={13} /> Print
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopyMarkdown(activeSaved.team_cv_markdown)}
                    >
                      {copiedFlag ? <Check size={13} /> : <Copy size={13} />} Copy
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => loadSavedIntoBuilder(activeSaved)}
                    >
                      <Pencil size={13} /> Edit / New Ver
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--danger)' }}
                      disabled={deletingId === activeSaved.id}
                      onClick={() => handleDeleteSaved(activeSaved)}
                      title="Delete Team CV packet"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Coverage Summary Pills */}
                <div className="chip-group" style={{ gap: 6 }}>
                  <span className="pill pill-blue">
                    <Users size={11} /> {activeSaved.coverage_summary.total_members} Members ({activeSaved.coverage_summary.lead_count} Lead/QA · {activeSaved.coverage_summary.specialist_count} Specialist)
                  </span>
                  {activeSaved.coverage_summary.language_coverage.map((l) => (
                    <span key={l.language} className="pill pill-ok">
                      {l.language}: {l.member_count} (up to {l.highest_proficiency})
                    </span>
                  ))}
                  {activeSaved.coverage_summary.top_tools.slice(0, 5).map((t) => (
                    <span key={t} className="pill pill-muted">Tool: {t}</span>
                  ))}
                </div>

                {activeSaved.coverage_summary.coverage_gaps.length > 0 && (
                  <div className="banner banner-warn" style={{ padding: '8px 12px', fontSize: 12 }}>
                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong>Internal Coverage Gaps (not in client PDF):</strong>{' '}
                      {activeSaved.coverage_summary.coverage_gaps.join(' · ')}
                    </div>
                  </div>
                )}

                {/* Member Roster Table */}
                <div className="card">
                  <div className="table-wrap">
                    <table className="data-table" style={{ fontSize: 12.5 }}>
                      <thead>
                        <tr>
                          <th>Member / Resource Code</th>
                          <th>Pod Role</th>
                          <th>Proposed Title</th>
                          <th>Verified Languages</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeSaved.members.map((m) => (
                          <tr key={m.member_key}>
                            <td>
                              <strong>{m.display_name}</strong>
                              <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                                {m.resource_code}
                              </div>
                            </td>
                            <td>
                              <span className="pill pill-blue">{m.pod_role}</span>
                            </td>
                            <td>
                              {m.proposed_title}
                              {m.allocation ? ` (${m.allocation})` : ''}
                            </td>
                            <td>
                              {m.languages.map((l) => `${l.language} (${l.proficiency})`).join(', ') || '—'}
                            </td>
                            <td>
                              {m.employee_id ? (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => onOpenEmployee(m.employee_id!)}
                                >
                                  Master Profile
                                </button>
                              ) : (
                                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                                  ACES Team Member
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              {/* Formatted Document Preview */}
              <section className="card card-pad">
                <span className="kicker">CLIENT-FACING TEAM CV DOCUMENT</span>
                <div style={{ marginTop: 8 }}>
                  <TeamMarkdownSheet markdown={activeSaved.team_cv_markdown} />
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
