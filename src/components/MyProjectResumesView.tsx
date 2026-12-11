'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileText,
  GraduationCap,
  Languages,
  Plus,
  Printer,
  Save,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { getBatchResumeContent } from '@/lib/batch-prompt-utils';
import { formatShortDate } from '@/lib/constants';
import {
  ACES_PROJECT_CATEGORY_PRESETS,
  ACES_PROJECT_PRESET_MAP,
  COMPANY_EXPERIENCE_TEMPLATES,
  evaluateResumeFreshness,
  LANGUAGE_PROFICIENCY_OPTIONS,
  RESUME_DESIGN_TEMPLATES,
} from '@/lib/project-resume-engine';
import { openPrintableResume } from '@/lib/resume-pdf';
import type {
  AcesProjectCategory,
  Company,
  EmployeeCertification,
  EmployeeEducation,
  EmployeeLanguage,
  EmployeeRecord,
  EmployeeWorkExperience,
  LanguageProficiencyLevel,
  ProjectResumeRecord,
  ResumeContactVisibility,
  ResumeProject,
  TeamMember,
} from '@/lib/types';

interface MyProjectResumesViewProps {
  currentUser: TeamMember;
  employee: EmployeeRecord | null;
  projectResumes: ProjectResumeRecord[];
  projects: ResumeProject[];
  companies: Company[];
  onRefreshWorkspace: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

export default function MyProjectResumesView({
  currentUser,
  employee,
  projectResumes,
  projects,
  companies,
  onRefreshWorkspace,
  onToast,
}: MyProjectResumesViewProps) {
  const [activeTab, setActiveTab] = useState<'resumes' | 'profile'>('resumes');
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});

  // Master Profile form state
  const [fullName, setFullName] = useState(employee?.full_name || currentUser.full_name || '');
  const [preferredResumeName, setPreferredResumeName] = useState(
    employee?.preferred_resume_name || employee?.full_name || currentUser.full_name || ''
  );
  const [roleTitle, setRoleTitle] = useState(employee?.role_title || currentUser.title || '');
  const [domain, setDomain] = useState(employee?.domain || '');
  const [experienceYears, setExperienceYears] = useState(
    employee?.experience_years != null ? String(employee.experience_years) : ''
  );
  const [location, setLocation] = useState(employee?.location || '');
  const [phone, setPhone] = useState(employee?.phone || '');
  const [linkedinUrl, setLinkedinUrl] = useState(employee?.linkedin_url || '');
  const [portfolioUrl, setPortfolioUrl] = useState(employee?.portfolio_url || '');
  const [credentials, setCredentials] = useState(employee?.credentials || '');
  const [skillsText, setSkillsText] = useState((employee?.skills || []).join(', '));
  const [toolsText, setToolsText] = useState((employee?.tools || []).join(', '));
  const [resumeText, setResumeText] = useState(employee?.resume_text || '');

  const [contactVis, setContactVis] = useState<ResumeContactVisibility>(
    employee?.contact_visibility || {
      show_email: true,
      show_phone: false,
      show_location: true,
      show_linkedin: true,
      show_portfolio: true,
    }
  );
  const [workExperiences, setWorkExperiences] = useState<EmployeeWorkExperience[]>(
    employee?.work_experiences || []
  );
  const [educationList, setEducationList] = useState<EmployeeEducation[]>(
    employee?.education || []
  );
  const [languagesList, setLanguagesList] = useState<EmployeeLanguage[]>(
    employee?.languages || []
  );
  const [certList, setCertList] = useState<EmployeeCertification[]>(
    employee?.certifications || []
  );
  const [savingProfile, setSavingProfile] = useState(false);

  // Add Company-Based Related Experience Form
  const [showAddExp, setShowAddExp] = useState(false);
  const [expCompanyName, setExpCompanyName] = useState('ACES Intelligence');
  const [expCompanyId, setExpCompanyId] = useState('');
  const [expRoleTitle, setExpRoleTitle] = useState('');
  const [expType, setExpType] = useState<EmployeeWorkExperience['employment_type']>('company_related');
  const [expStartDate, setExpStartDate] = useState('');
  const [expEndDate, setExpEndDate] = useState('');
  const [expCategories, setExpCategories] = useState<AcesProjectCategory[]>([]);
  const [expSummary, setExpSummary] = useState('');
  const [expHighlights, setExpHighlights] = useState('');
  const [expTools, setExpTools] = useState('');
  const [expLanguages, setExpLanguages] = useState('');
  const [expConfirmed, setExpConfirmed] = useState(true);

  const projMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  // Strictly scoped to this employee's finalized resumes
  const ownFinalizedResumes = useMemo(() => {
    if (!employee) return [];
    return projectResumes
      .filter((r) => r.employee_id === employee.id && r.status === 'finalized')
      .sort((a, b) => b.version - a.version || b.generated_at.localeCompare(a.generated_at));
  }, [employee, projectResumes]);

  const groupedByProject = useMemo(() => {
    const map = new Map<string, ProjectResumeRecord[]>();
    for (const r of ownFinalizedResumes) {
      const list = map.get(r.project_id) || [];
      list.push(r);
      map.set(r.project_id, list);
    }
    return Array.from(map.entries()).map(([projectId, versions]) => {
      const sorted = [...versions].sort(
        (a, b) => b.version - a.version || b.generated_at.localeCompare(a.generated_at)
      );
      const latest = sorted[0];
      const proj = projMap.get(projectId) || null;
      const freshness = evaluateResumeFreshness(latest, employee, proj);
      return {
        projectId,
        project: proj,
        latest,
        olderVersions: sorted.slice(1),
        freshness,
      };
    });
  }, [ownFinalizedResumes, projMap, employee]);

  const flaggedCount = useMemo(
    () => groupedByProject.filter((g) => g.freshness.needs_regeneration).length,
    [groupedByProject]
  );

  function applyCompanyExpTemplate(tplId: string) {
    const tpl = COMPANY_EXPERIENCE_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setExpCompanyName(tpl.company_name);
    setExpRoleTitle(tpl.role_title);
    setExpType('company_related');
    setExpCategories(tpl.project_categories);
    setExpSummary('');
    setExpHighlights(tpl.highlight_suggestions.join('\n'));
    setExpTools(tpl.tools_used.join(', '));
    setExpLanguages(tpl.languages_used.join(', '));
  }

  function handleAddExperienceItem() {
    if (!expCompanyName.trim() || !expRoleTitle.trim()) {
      onToast('Company name and role title are required.', true);
      return;
    }
    const item: EmployeeWorkExperience = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      company_name: expCompanyName.trim(),
      role_title: expRoleTitle.trim(),
      employment_type: expType,
      related_company_id: expCompanyId || null,
      start_date: expStartDate.trim(),
      end_date: expEndDate.trim(),
      location: location.trim(),
      project_categories: expCategories,
      summary: expSummary.trim(),
      highlights: expHighlights
        .split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean),
      tools_used: expTools
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      languages_used: expLanguages
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      confirmed: expConfirmed,
    };
    setWorkExperiences((prev) => [item, ...prev]);
    setShowAddExp(false);
    setExpRoleTitle('');
    setExpSummary('');
    setExpHighlights('');
    onToast('Added work experience to draft. Click "Save Master Profile" to persist.');
  }

  async function handleSaveMasterProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch('/api/my-profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim() || currentUser.full_name,
          preferred_resume_name: preferredResumeName.trim() || fullName.trim() || currentUser.full_name,
          role_title: roleTitle.trim(),
          domain: domain.trim(),
          experience_years: experienceYears ? Number(experienceYears) : null,
          location: location.trim(),
          phone: phone.trim(),
          linkedin_url: linkedinUrl.trim(),
          portfolio_url: portfolioUrl.trim(),
          credentials: credentials.trim(),
          skills: skillsText,
          tools: toolsText,
          contact_visibility: contactVis,
          work_experiences: workExperiences,
          education: educationList.filter((ed) => ed.institution.trim() || ed.degree.trim()),
          languages: languagesList.filter((l) => l.language.trim()),
          certifications: certList.filter((c) => c.name.trim()),
          resume_text: resumeText,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Failed to save profile (HTTP ${res.status})`);
      }
      await onRefreshWorkspace();
      onToast('Saved your Master Profile. Affected project resumes will show a regeneration flag.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save master profile.', true);
    } finally {
      setSavingProfile(false);
    }
  }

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
            <span className="kicker-muted">EMPLOYEE SELF-SERVICE /</span> MY PROJECT RESUMES
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Your master profile &amp; <span className="serif">project resumes.</span>
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>
            Maintain your details once in your Master Profile, choose which contact fields appear on
            exports, and download only your own finalized resumes by ACES project.
          </p>
        </div>

        <div className="tabs" role="tablist" aria-label="Employee resume sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'resumes'}
            className={`tab-btn ${activeTab === 'resumes' ? 'active' : ''}`}
            onClick={() => setActiveTab('resumes')}
          >
            <FileText size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
            My Project Resumes ({groupedByProject.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'profile'}
            className={`tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => setActiveTab('profile')}
          >
            <UserCheck size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
            My Master Profile
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="kpi-grid-4" style={{ marginBottom: 16 }}>
        <div className="kpi-card">
          <div className="kpi-label">Active Project Resumes</div>
          <div className="kpi-value mono">{groupedByProject.length}</div>
          <div className="kpi-sub">{ownFinalizedResumes.length} finalized copy/copies total</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Regeneration Status</div>
          <div
            className="kpi-value mono"
            style={{ color: flaggedCount > 0 ? 'var(--warn)' : 'var(--ok)' }}
          >
            {flaggedCount > 0 ? `${flaggedCount} Flagged` : 'Up to Date'}
          </div>
          <div className="kpi-sub">Updates trigger admin regeneration alert</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Confirmed Work History</div>
          <div className="kpi-value mono">{workExperiences.filter((w) => w.confirmed).length}</div>
          <div className="kpi-sub">Used across tailored project resumes</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Languages &amp; Tools</div>
          <div className="kpi-value mono">
            {languagesList.length} / {toolsText.split(',').filter((x) => x.trim()).length}
          </div>
          <div className="kpi-sub">Verified languages / listed tools</div>
        </div>
      </section>

      {/* ==================== TAB 1: MY PROJECT RESUMES ==================== */}
      {activeTab === 'resumes' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {groupedByProject.length === 0 ? (
            <section className="card card-pad empty-state" style={{ padding: 36 }}>
              <FileText size={28} style={{ color: 'var(--muted-2)', marginBottom: 8 }} />
              <h3 style={{ margin: '0 0 6px' }}>No Finalized Project Resumes Yet</h3>
              <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--muted)', maxWidth: 520 }}>
                Once an admin generates a finalized resume for you on an ACES project, it will
                appear here grouped by project with version history and one-click PDF download.
                Make sure your Master Profile is up to date!
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setActiveTab('profile')}
              >
                <UserCheck size={14} /> Update My Master Profile
              </button>
            </section>
          ) : (
            groupedByProject.map(({ projectId, latest, olderVersions, freshness }) => {
              const isExpanded = Boolean(expandedProjects[projectId]);
              const designMeta = RESUME_DESIGN_TEMPLATES.find((t) => t.id === latest.design_template);
              return (
                <section key={projectId} className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="pill pill-blue">
                          {ACES_PROJECT_PRESET_MAP[latest.project_category]?.label || 'ACES Project'}
                        </span>
                        <span className="pill pill-ok mono">Finalized v{latest.version}</span>
                        {designMeta && <span className="pill pill-muted">{designMeta.label}</span>}
                        {freshness.needs_regeneration ? (
                          <span className="pill pill-warn">
                            <AlertTriangle size={11} /> Flagged for Regeneration
                          </span>
                        ) : (
                          <span className="pill pill-ok">
                            <CheckCircle2 size={11} /> Current
                          </span>
                        )}
                      </div>
                      <h3 style={{ margin: '8px 0 3px', fontSize: 18, color: 'var(--ink)' }}>
                        {latest.project_name}
                      </h3>
                      <div style={{ fontSize: 13, color: 'var(--blue)', fontWeight: 600 }}>
                        {latest.target_role_label}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                        Generated {formatShortDate(latest.generated_at)} · File:{' '}
                        <span className="mono">{latest.filename}</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <a
                        className="btn btn-primary btn-sm"
                        href={`/api/project-resumes/${latest.id}/pdf`}
                        download={latest.filename}
                      >
                        <Download size={13} /> Download PDF (v{latest.version})
                      </a>
                      <a
                        className="btn btn-secondary btn-sm"
                        href={`/project-resumes/${latest.id}/preview`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Eye size={13} /> Preview Page
                      </a>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          openPrintableResume({
                            fullName: latest.preferred_resume_name,
                            ...getBatchResumeContent(latest),
                            targetRoleLabel: latest.target_role_label,
                            email: latest.visible_contact?.email,
                            phone: latest.visible_contact?.phone,
                            location: latest.visible_contact?.location,
                            linkedinUrl: latest.visible_contact?.linkedin_url,
                            portfolioUrl: latest.visible_contact?.portfolio_url,
                            projectLabel: latest.project_name,
                            designTemplate: latest.design_template,
                          })
                        }
                      >
                        <Printer size={13} /> View / Print
                      </button>
                    </div>
                  </div>

                  {freshness.needs_regeneration && (
                    <div className="banner banner-warn" style={{ padding: '8px 12px', fontSize: 12 }}>
                      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <strong>Regeneration Requested:</strong> {freshness.reasons.join(' ')} Your
                        previous v{latest.version} PDF remains safely downloadable until an admin
                        generates v{latest.version + 1}.
                      </div>
                    </div>
                  )}

                  {latest.tailored_summary && (
                    <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink)', lineHeight: 1.5 }}>
                      {latest.tailored_summary}
                    </p>
                  )}

                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    <strong>Contact details shown on this export:</strong>{' '}
                    {Object.entries(latest.visible_contact || {})
                      .filter(([, v]) => Boolean(v))
                      .map(([k, v]) => `${k.replace('_url', '')}: ${v}`)
                      .join(' · ') || 'None'}
                  </div>

                  {olderVersions.length > 0 && (
                    <div style={{ paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          setExpandedProjects((prev) => ({
                            ...prev,
                            [projectId]: !isExpanded,
                          }))
                        }
                      >
                        {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        Previous finalized copies ({olderVersions.length})
                      </button>
                      {isExpanded && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                          {olderVersions.map((old) => (
                            <div
                              key={old.id}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '8px 10px',
                                borderRadius: 8,
                                background: 'var(--bg)',
                                fontSize: 12,
                              }}
                            >
                              <span>
                                <strong className="mono">v{old.version}</strong> · Generated{' '}
                                {formatShortDate(old.generated_at)} ·{' '}
                                <span className="mono">{old.filename}</span>
                              </span>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                <a
                                  className="btn btn-ghost btn-sm"
                                  href={`/project-resumes/${old.id}/preview`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <Eye size={12} /> Preview
                                </a>
                                <a
                                  className="btn btn-secondary btn-sm"
                                  href={`/api/project-resumes/${old.id}/pdf`}
                                  download={old.filename}
                                >
                                  <Download size={12} /> Download v{old.version}
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })
          )}
        </div>
      )}

      {/* ==================== TAB 2: MY MASTER PROFILE ==================== */}
      {activeTab === 'profile' && (
        <form onSubmit={handleSaveMasterProfile} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Identity & Contact Visibility */}
          <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <span className="kicker">MASTER IDENTITY &amp; CONTACT VISIBILITY</span>
                <h3 style={{ margin: '2px 0 0', fontSize: 16 }}>
                  Preferred Resume Name &amp; Export Contact Controls
                </h3>
              </div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingProfile}>
                <Save size={14} /> {savingProfile ? 'Saving...' : 'Save Master Profile'}
              </button>
            </div>

            <div className="grid-3">
              <div className="field">
                <label className="label">Preferred Resume Name *</label>
                <input
                  className="input"
                  required
                  value={preferredResumeName}
                  onChange={(e) => setPreferredResumeName(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">Full Name</label>
                <input
                  className="input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">Current Role Title</label>
                <input
                  className="input"
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                />
              </div>
            </div>

            <div className="grid-3">
              <div className="field">
                <label className="label">Primary Domain</label>
                <input
                  className="input"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">Years of Experience</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  step="0.5"
                  value={experienceYears}
                  onChange={(e) => setExperienceYears(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">Credentials / Licenses Summary</label>
                <input
                  className="input"
                  value={credentials}
                  onChange={(e) => setCredentials(e.target.value)}
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label className="label">Location</label>
                <input
                  className="input"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">Phone</label>
                <input
                  className="input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label className="label">LinkedIn URL</label>
                <input
                  className="input"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">Portfolio / GitHub URL</label>
                <input
                  className="input"
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                />
              </div>
            </div>

            <div style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--line)' }}>
              <span className="kicker">CHOOSE WHICH CONTACT DETAILS APPEAR ON EXPORTED RESUMES</span>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 8, fontSize: 13 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={contactVis.show_email}
                    onChange={(e) => setContactVis((p) => ({ ...p, show_email: e.target.checked }))}
                  />
                  Email ({employee?.email || currentUser.email})
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={contactVis.show_phone}
                    onChange={(e) => setContactVis((p) => ({ ...p, show_phone: e.target.checked }))}
                  />
                  Phone
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={contactVis.show_location}
                    onChange={(e) => setContactVis((p) => ({ ...p, show_location: e.target.checked }))}
                  />
                  Location
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={contactVis.show_linkedin}
                    onChange={(e) => setContactVis((p) => ({ ...p, show_linkedin: e.target.checked }))}
                  />
                  LinkedIn
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={contactVis.show_portfolio}
                    onChange={(e) => setContactVis((p) => ({ ...p, show_portfolio: e.target.checked }))}
                  />
                  Portfolio
                </label>
              </div>
            </div>
          </section>

          {/* Skills, Tools, Languages, Education, Certifications */}
          <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <span className="kicker">SKILLS, TOOLS, LANGUAGES, EDUCATION &amp; CERTIFICATIONS</span>

            <div className="grid-2">
              <div className="field">
                <label className="label">Confirmed Skills (comma separated)</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 68 }}
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="label">Verified Tools (comma separated)</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 68 }}
                  placeholder="Praat, Audacity, Aegisub, Python, CVAT..."
                  value={toolsText}
                  onChange={(e) => setToolsText(e.target.value)}
                />
              </div>
            </div>

            {/* Languages */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Languages size={13} /> Languages &amp; Proficiency Levels
                </label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setLanguagesList((prev) => [
                      ...prev,
                      { language: '', proficiency: 'Fluent (C2)', verified: false },
                    ])
                  }
                >
                  <Plus size={12} /> Add Language
                </button>
              </div>
              {languagesList.map((lang, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                  <input
                    className="input"
                    style={{ flex: '1 1 160px' }}
                    placeholder="Language (e.g. Tagalog, English)"
                    value={lang.language}
                    onChange={(e) =>
                      setLanguagesList((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, language: e.target.value } : l))
                      )
                    }
                  />
                  <select
                    className="select"
                    style={{ flex: '1 1 180px' }}
                    value={lang.proficiency}
                    onChange={(e) =>
                      setLanguagesList((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, proficiency: e.target.value as LanguageProficiencyLevel }
                            : l
                        )
                      )
                    }
                  >
                    {LANGUAGE_PROFICIENCY_OPTIONS.map((lvl) => (
                      <option key={lvl} value={lvl}>{lvl}</option>
                    ))}
                  </select>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(lang.verified)}
                      onChange={(e) =>
                        setLanguagesList((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, verified: e.target.checked } : l))
                        )
                      }
                    />
                    Verified
                  </label>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setLanguagesList((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>

            {/* Education */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <GraduationCap size={13} /> Education
                </label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setEducationList((prev) => [
                      ...prev,
                      {
                        id: `edu-${Date.now()}`,
                        institution: '',
                        degree: '',
                        field_of_study: '',
                        start_year: '',
                        end_year: '',
                      },
                    ])
                  }
                >
                  <Plus size={12} /> Add Education
                </button>
              </div>
              {educationList.map((edu, idx) => (
                <div key={edu.id || idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 1fr 1fr auto', gap: 8, marginTop: 6 }}>
                  <input
                    className="input"
                    placeholder="Institution"
                    value={edu.institution}
                    onChange={(e) =>
                      setEducationList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, institution: e.target.value } : item))
                      )
                    }
                  />
                  <input
                    className="input"
                    placeholder="Degree & Major"
                    value={edu.degree}
                    onChange={(e) =>
                      setEducationList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, degree: e.target.value } : item))
                      )
                    }
                  />
                  <input
                    className="input"
                    placeholder="Start Yr"
                    value={edu.start_year}
                    onChange={(e) =>
                      setEducationList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, start_year: e.target.value } : item))
                      )
                    }
                  />
                  <input
                    className="input"
                    placeholder="End Yr"
                    value={edu.end_year}
                    onChange={(e) =>
                      setEducationList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, end_year: e.target.value } : item))
                      )
                    }
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setEducationList((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>

            {/* Certifications */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Award size={13} /> Certifications &amp; Licenses
                </label>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setCertList((prev) => [
                      ...prev,
                      { id: `cert-${Date.now()}`, name: '', issuer: '', year: '' },
                    ])
                  }
                >
                  <Plus size={12} /> Add Certification
                </button>
              </div>
              {certList.map((cert, idx) => (
                <div key={cert.id || idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1.5fr 90px auto', gap: 8, marginTop: 6 }}>
                  <input
                    className="input"
                    placeholder="Certification / License Name"
                    value={cert.name}
                    onChange={(e) =>
                      setCertList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                      )
                    }
                  />
                  <input
                    className="input"
                    placeholder="Issuer"
                    value={cert.issuer}
                    onChange={(e) =>
                      setCertList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, issuer: e.target.value } : item))
                      )
                    }
                  />
                  <input
                    className="input"
                    placeholder="Year"
                    value={cert.year}
                    onChange={(e) =>
                      setCertList((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, year: e.target.value } : item))
                      )
                    }
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setCertList((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Company-Based Related Experience & Work History */}
          <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <span className="kicker">WORK EXPERIENCE &amp; COMPANY-BASED RELATED EXPERIENCE</span>
                <h3 style={{ margin: '2px 0 0', fontSize: 16 }}>
                  Confirmed Roles Used for Project Tailoring
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowAddExp((v) => !v)}
              >
                <Briefcase size={13} /> + Add Company-Based Related Experience
              </button>
            </div>

            {showAddExp && (
              <div className="ai-form-card" style={{ padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>Add Confirmed Company-Based Related Experience</strong>
                  <select
                    className="select"
                    style={{ width: 'auto', fontSize: 12 }}
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) applyCompanyExpTemplate(e.target.value);
                    }}
                  >
                    <option value="">Optional: Pre-fill from ACES Pod Template...</option>
                    {COMPANY_EXPERIENCE_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>

                <div className="grid-3">
                  <div className="field">
                    <label className="label">Company / Account *</label>
                    <input
                      className="input"
                      value={expCompanyName}
                      onChange={(e) => setExpCompanyName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label">Related CRM Company (Optional)</label>
                    <select
                      className="select"
                      value={expCompanyId}
                      onChange={(e) => {
                        setExpCompanyId(e.target.value);
                        const comp = companies.find((c) => c.id === e.target.value);
                        if (comp) setExpCompanyName(`ACES Intelligence (${comp.name} Engagement)`);
                      }}
                    >
                      <option value="">— ACES Internal / Prior Employer —</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label className="label">Your Actual Role Title *</label>
                    <input
                      className="input"
                      placeholder="e.g. Speech Evaluation Specialist"
                      value={expRoleTitle}
                      onChange={(e) => setExpRoleTitle(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid-3">
                  <div className="field">
                    <label className="label">Experience Type</label>
                    <select
                      className="select"
                      value={expType}
                      onChange={(e) =>
                        setExpType(e.target.value as EmployeeWorkExperience['employment_type'])
                      }
                    >
                      <option value="company_related">Company-Based Related Experience</option>
                      <option value="aces_project">ACES Project Role</option>
                      <option value="prior_role">Prior Employer</option>
                      <option value="freelance">Freelance / Contract</option>
                    </select>
                  </div>
                  <div className="field">
                    <label className="label">Your Start Date (e.g. 2024-05)</label>
                    <input
                      className="input"
                      placeholder="YYYY-MM"
                      value={expStartDate}
                      onChange={(e) => setExpStartDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label">Your End Date (or Present)</label>
                    <input
                      className="input"
                      placeholder="Present"
                      value={expEndDate}
                      onChange={(e) => setExpEndDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field">
                  <label className="label">Tag Relevant ACES Project Categories</label>
                  <div className="chip-group">
                    {ACES_PROJECT_CATEGORY_PRESETS.filter((p) => p.id !== 'custom').map((cat) => {
                      const active = expCategories.includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          className={`chip-toggle ${active ? 'selected' : ''}`}
                          onClick={() =>
                            setExpCategories((prev) =>
                              active ? prev.filter((c) => c !== cat.id) : [...prev, cat.id]
                            )
                          }
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label className="label">Your Confirmed Responsibilities / Highlights (one per line)</label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 74 }}
                      placeholder="State only your own verified individual duties and outcomes..."
                      value={expHighlights}
                      onChange={(e) => setExpHighlights(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label className="label">Summary, Tools &amp; Languages Used</label>
                    <input
                      className="input"
                      placeholder="Short 1-line summary..."
                      value={expSummary}
                      onChange={(e) => setExpSummary(e.target.value)}
                    />
                    <div className="grid-2" style={{ marginTop: 6 }}>
                      <input
                        className="input"
                        placeholder="Tools (Praat, Aegisub...)"
                        value={expTools}
                        onChange={(e) => setExpTools(e.target.value)}
                      />
                      <input
                        className="input"
                        placeholder="Languages (English, Tagalog...)"
                        value={expLanguages}
                        onChange={(e) => setExpLanguages(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={expConfirmed}
                      onChange={(e) => setExpConfirmed(e.target.checked)}
                    />
                    Confirm this reflects my own actual verified dates &amp; individual work
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setShowAddExp(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleAddExperienceItem}
                    >
                      Add to Experience List
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {workExperiences.map((exp) => (
                <div key={exp.id} className="project-resume-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <strong>{exp.role_title}</strong> — {exp.company_name}{' '}
                      {(exp.start_date || exp.end_date) && (
                        <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>
                          ({[exp.start_date, exp.end_date].filter(Boolean).join(' – ')})
                        </span>
                      )}
                      <div className="chip-group" style={{ marginTop: 4 }}>
                        <span className="pill pill-blue">{exp.employment_type}</span>
                        {exp.project_categories.map((c) => (
                          <span key={c} className="pill pill-muted">
                            {ACES_PROJECT_PRESET_MAP[c]?.label || c}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ color: 'var(--danger)' }}
                      onClick={() =>
                        setWorkExperiences((prev) => prev.filter((w) => w.id !== exp.id))
                      }
                      title="Remove experience"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  {exp.highlights.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5 }}>
                      {exp.highlights.map((h, i) => (
                        <li key={i}>{h}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {workExperiences.length === 0 && (
                <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)' }}>
                  No structured work experiences added yet. Click &ldquo;+ Add Company-Based Related
                  Experience&rdquo; above.
                </p>
              )}
            </div>

            <div className="field">
              <label className="label">Master Resume Text / Markdown Backup</label>
              <textarea
                className="textarea mono"
                style={{ minHeight: 140, fontSize: 12 }}
                value={resumeText}
                onChange={(e) => setResumeText(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                <Save size={14} /> {savingProfile ? 'Saving Master Profile...' : 'Save Master Profile'}
              </button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
