'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  FileText,
  FolderKanban,
  Layers,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { formatShortDate } from '@/lib/constants';
import {
  BATCH_PROMPT_PRESETS,
  type BatchPromptPreset,
  formatNeedsReviewList,
  formatPromptBatchMarkdown,
  getResourceCode,
  parsePastedResourceRecords,
  parsePromptDirectives,
} from '@/lib/batch-prompt-utils';
import {
  ACES_PROJECT_CATEGORY_PRESETS,
  ACES_PROJECT_PRESET_MAP,
  evaluateResumeFreshness,
  LANGUAGE_PROFICIENCY_OPTIONS,
  RESUME_DESIGN_TEMPLATES,
  RESUME_EXPERIENCE_VARIANTS,
} from '@/lib/project-resume-engine';
import { openPdfPreviewTab, openPrintableResume } from '@/lib/resume-pdf';
import type {
  AcesProjectCategory,
  BatchResumeMode,
  Company,
  EmployeeRecord,
  PartnerRecord,
  ProjectLanguageRequirement,
  ProjectResumeDraftPreview,
  ProjectResumeRecord,
  ResumeBatchRun,
  ResumeDesignTemplate,
  ResumeExperienceVariant,
  ResumeProject,
} from '@/lib/types';

interface ProjectsViewProps {
  projects: ResumeProject[];
  projectResumes: ProjectResumeRecord[];
  batchRuns: ResumeBatchRun[];
  employees: EmployeeRecord[];
  companies: Company[];
  partners: PartnerRecord[];
  hasGeminiKey: boolean;
  initialProjectId?: string;
  onCreateProject: (payload: Record<string, unknown>) => Promise<ResumeProject>;
  onUpdateProject: (id: string, patch: Record<string, unknown>) => Promise<ResumeProject>;
  onDeleteProject: (id: string) => Promise<void>;
  onOpenEmployee: (employeeId: string) => void;
  onCreateTeamCv?: (projectId: string) => void;
  onRefreshWorkspace: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const STATUS_BADGE: Record<ResumeProject['status'], { label: string; cls: string }> = {
  active: { label: 'Active', cls: 'pill-ok' },
  staffing: { label: 'Staffing', cls: 'pill-blue' },
  scoping: { label: 'Scoping', cls: 'pill-warn' },
  completed: { label: 'Completed', cls: 'pill-muted' },
  archived: { label: 'Archived', cls: 'pill-muted' },
};

function parseListInput(raw: string): string[] {
  return (raw || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseLineInput(raw: string): string[] {
  return (raw || '')
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export default function ProjectsView({
  projects,
  projectResumes,
  batchRuns,
  employees,
  companies,
  partners,
  hasGeminiKey,
  initialProjectId,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onOpenEmployee,
  onCreateTeamCv,
  onRefreshWorkspace,
  onToast,
}: ProjectsViewProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    initialProjectId || projects[0]?.id || ''
  );
  const [projectSearch, setProjectSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Create/Edit Project Modal State
  const [projectModalMode, setProjectModalMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [pName, setPName] = useState('');
  const [pCategory, setPCategory] = useState<AcesProjectCategory>('cmos_speech_eval');
  const [pTargetRole, setPTargetRole] = useState('');
  const [pStatus, setPStatus] = useState<ResumeProject['status']>('active');
  const [pClientName, setPClientName] = useState('');
  const [pCompanyId, setPCompanyId] = useState('');
  const [pPartnerId, setPPartnerId] = useState('');
  const [pDescription, setPDescription] = useState('');
  const [pResponsibilities, setPResponsibilities] = useState('');
  const [pReqSkills, setPReqSkills] = useState('');
  const [pPrefSkills, setPPrefSkills] = useState('');
  const [pReqTools, setPReqTools] = useState('');
  const [pQualifications, setPQualifications] = useState('');
  const [pLanguages, setPLanguages] = useState<ProjectLanguageRequirement[]>([]);
  const [pAllowTransferable, setPAllowTransferable] = useState(true);
  const [savingProject, setSavingProject] = useState(false);

  // Batch Resume Generator Modal State
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchMode, setBatchMode] = useState<BatchResumeMode>('project');
  const [batchStep, setBatchStep] = useState<'select' | 'preview' | 'results'>('select');
  const [empSearch, setEmpSearch] = useState('');
  const [empDomainFilter, setEmpDomainFilter] = useState('all');
  const [empAvailFilter, setEmpAvailFilter] = useState('all');
  const [empLangFilter, setEmpLangFilter] = useState('all');
  const [empHistoryFilter, setEmpHistoryFilter] = useState<'all' | 'confirmed_work' | 'stale_only'>('all');
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);
  const [randomizeDesign, setRandomizeDesign] = useState(true);
  const [randomizeExperience, setRandomizeExperience] = useState(true);
  const [defaultDesign, setDefaultDesign] = useState<ResumeDesignTemplate>('cobalt_executive');
  const [useAiPolish, setUseAiPolish] = useState(false);
  const [previewSeed, setPreviewSeed] = useState<number>(101);
  const [buildingPreview, setBuildingPreview] = useState(false);
  const [previewProgressText, setPreviewProgressText] = useState('');
  const [previews, setPreviews] = useState<ProjectResumeDraftPreview[]>([]);
  const [editingDraftEmpId, setEditingDraftEmpId] = useState<string | null>(null);
  const [generatingBatch, setGeneratingBatch] = useState(false);
  const [downloadingDraftZip, setDownloadingDraftZip] = useState(false);
  const [copiedOutputType, setCopiedOutputType] = useState<'all' | 'review' | null>(null);
  const [latestBatchRun, setLatestBatchRun] = useState<ResumeBatchRun | null>(null);

  // Prompt Mode State (defaulting to VerboLabs Education Localization preset)
  const [promptPresetId, setPromptPresetId] = useState<BatchPromptPreset['id']>(
    BATCH_PROMPT_PRESETS[0].id
  );
  const [promptText, setPromptText] = useState<string>(BATCH_PROMPT_PRESETS[0].prompt);
  const [promptAssignmentLabel, setPromptAssignmentLabel] = useState<string>(
    BATCH_PROMPT_PRESETS[0].assignment_label
  );
  const [promptSubmissionHeader, setPromptSubmissionHeader] = useState<string>(
    BATCH_PROMPT_PRESETS[0].submission_header
  );
  const [promptCompanyPoolText, setPromptCompanyPoolText] = useState<string>(
    BATCH_PROMPT_PRESETS[0].company_pool.join(', ')
  );
  const [promptFilenamePattern, setPromptFilenamePattern] = useState<string>(
    BATCH_PROMPT_PRESETS[0].filename_pattern
  );
  const [promptOnePageStrict, setPromptOnePageStrict] = useState<boolean>(
    BATCH_PROMPT_PRESETS[0].one_page_strict
  );
  const [promptUseGemini, setPromptUseGemini] = useState<boolean>(hasGeminiKey);
  const [showPastedRecords, setShowPastedRecords] = useState<boolean>(false);
  const [pastedResourcesText, setPastedResourcesText] = useState<string>('');

  const parsedAdhocCount = useMemo(
    () => parsePastedResourceRecords(pastedResourcesText).length,
    [pastedResourcesText]
  );

  // History expand state
  const [expandedEmpHistory, setExpandedEmpHistory] = useState<Record<string, boolean>>({});

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (categoryFilter !== 'all' && p.project_category !== categoryFilter) return false;
      if (q) {
        const hay = `${p.name} ${p.target_role} ${p.client_name || ''} ${p.required_skills.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [projects, projectSearch, categoryFilter]);

  const activeProject = useMemo(
    () =>
      projects.find((p) => p.id === selectedProjectId) ||
      filteredProjects[0] ||
      projects[0] ||
      null,
    [projects, filteredProjects, selectedProjectId]
  );

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const projMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const stats = useMemo(() => {
    const activeCount = projects.filter((p) => p.status === 'active' || p.status === 'staffing').length;
    let flaggedCount = 0;
    const latestMap = new Map<string, ProjectResumeRecord>();
    for (const r of projectResumes) {
      const key = `${r.project_id}::${r.employee_id}`;
      const existing = latestMap.get(key);
      if (!existing || r.version > existing.version) {
        latestMap.set(key, r);
      }
    }
    for (const r of latestMap.values()) {
      const fresh = evaluateResumeFreshness(
        r,
        empMap.get(r.employee_id),
        projMap.get(r.project_id)
      );
      if (fresh.needs_regeneration) flaggedCount++;
    }
    return {
      totalProjects: projects.length,
      activeCount,
      totalResumes: projectResumes.length,
      flaggedCount,
    };
  }, [projects, projectResumes, empMap, projMap]);

  const projectResumesForActive = useMemo(() => {
    if (!activeProject) return [];
    return projectResumes
      .filter((r) => r.project_id === activeProject.id)
      .sort((a, b) => b.version - a.version || b.generated_at.localeCompare(a.generated_at));
  }, [activeProject, projectResumes]);

  const groupedActiveResumes = useMemo(() => {
    const byEmp = new Map<string, ProjectResumeRecord[]>();
    for (const r of projectResumesForActive) {
      const list = byEmp.get(r.employee_id) || [];
      list.push(r);
      byEmp.set(r.employee_id, list);
    }
    return Array.from(byEmp.entries()).map(([employeeId, versions]) => {
      const sorted = [...versions].sort(
        (a, b) => b.version - a.version || b.generated_at.localeCompare(a.generated_at)
      );
      const latest = sorted[0];
      const emp = empMap.get(employeeId) || null;
      const freshness = evaluateResumeFreshness(latest, emp, activeProject);
      return {
        employeeId,
        employee: emp,
        latest,
        olderVersions: sorted.slice(1),
        freshness,
      };
    });
  }, [projectResumesForActive, empMap, activeProject]);

  const batchRunsForActive = useMemo(() => {
    if (!activeProject) return [];
    return batchRuns.filter((b) => b.project_id === activeProject.id);
  }, [activeProject, batchRuns]);

  const availableDomains = useMemo(
    () =>
      Array.from(new Set(employees.map((e) => e.domain.trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [employees]
  );

  const availableLanguages = useMemo(
    () =>
      Array.from(
        new Set(employees.flatMap((e) => (e.languages || []).map((l) => l.language.trim())).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b)),
    [employees]
  );

  const filteredBatchEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    const staleEmpSet = new Set(
      groupedActiveResumes.filter((g) => g.freshness.needs_regeneration).map((g) => g.employeeId)
    );
    return employees.filter((emp) => {
      if (empDomainFilter !== 'all' && emp.domain.trim() !== empDomainFilter) return false;
      if (empAvailFilter !== 'all' && emp.availability !== empAvailFilter) return false;
      if (
        empLangFilter !== 'all' &&
        !(emp.languages || []).some((l) => l.language.toLowerCase() === empLangFilter.toLowerCase())
      ) {
        return false;
      }
      if (
        empHistoryFilter === 'confirmed_work' &&
        (emp.work_experiences || []).filter((w) => w.confirmed !== false).length === 0
      ) {
        return false;
      }
      if (empHistoryFilter === 'stale_only' && !staleEmpSet.has(emp.id)) {
        return false;
      }
      if (q) {
        const hay = [
          emp.full_name,
          emp.preferred_resume_name,
          emp.email,
          emp.domain,
          emp.role_title,
          emp.skills.join(' '),
          emp.tools.join(' '),
          (emp.languages || []).map((l) => `${l.language} ${l.proficiency}`).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    employees,
    empSearch,
    empDomainFilter,
    empAvailFilter,
    empLangFilter,
    empHistoryFilter,
    groupedActiveResumes,
  ]);

  function openCreateProjectModal() {
    const preset = ACES_PROJECT_PRESET_MAP.cmos_speech_eval;
    setProjectModalMode('create');
    setPName('');
    setPCategory(preset.id);
    setPTargetRole(preset.default_target_role);
    setPStatus('active');
    setPClientName('');
    setPCompanyId('');
    setPPartnerId('');
    setPDescription(preset.description);
    setPResponsibilities(preset.default_responsibilities.join('\n'));
    setPReqSkills(preset.default_required_skills.join(', '));
    setPPrefSkills('');
    setPReqTools(preset.default_required_tools.join(', '));
    setPQualifications(preset.default_qualifications.join('\n'));
    setPLanguages([{ language: 'English', min_proficiency: 'Fluent (C2)' }]);
    setPAllowTransferable(true);
  }

  function openEditProjectModal(proj: ResumeProject) {
    setProjectModalMode('edit');
    setPName(proj.name);
    setPCategory(proj.project_category);
    setPTargetRole(proj.target_role);
    setPStatus(proj.status);
    setPClientName(proj.client_name || '');
    setPCompanyId(proj.client_company_id || '');
    setPPartnerId(proj.partner_id || '');
    setPDescription(proj.description);
    setPResponsibilities(proj.responsibilities.join('\n'));
    setPReqSkills(proj.required_skills.join(', '));
    setPPrefSkills(proj.preferred_skills.join(', '));
    setPReqTools(proj.required_tools.join(', '));
    setPQualifications(proj.relevant_qualifications.join('\n'));
    setPLanguages(proj.required_languages.length > 0 ? proj.required_languages : []);
    setPAllowTransferable(proj.allow_transferable);
  }

  function applyCategoryPreset(cat: AcesProjectCategory) {
    setPCategory(cat);
    const preset = ACES_PROJECT_PRESET_MAP[cat] || ACES_PROJECT_PRESET_MAP.custom;
    setPTargetRole(preset.default_target_role);
    setPDescription(preset.description);
    setPResponsibilities(preset.default_responsibilities.join('\n'));
    setPReqSkills(preset.default_required_skills.join(', '));
    setPReqTools(preset.default_required_tools.join(', '));
    setPQualifications(preset.default_qualifications.join('\n'));
  }

  async function handleSaveProject(e: React.FormEvent) {
    e.preventDefault();
    if (!pName.trim() || !pTargetRole.trim()) {
      onToast('Project name and target role are required.', true);
      return;
    }
    setSavingProject(true);
    try {
      const payload = {
        name: pName.trim(),
        project_category: pCategory,
        target_role: pTargetRole.trim(),
        status: pStatus,
        client_name: pClientName.trim(),
        client_company_id: pCompanyId || null,
        partner_id: pPartnerId || null,
        description: pDescription.trim(),
        responsibilities: parseLineInput(pResponsibilities),
        required_skills: parseListInput(pReqSkills),
        preferred_skills: parseListInput(pPrefSkills),
        required_tools: parseListInput(pReqTools),
        relevant_qualifications: parseLineInput(pQualifications),
        required_languages: pLanguages.filter((l) => l.language.trim()),
        allow_transferable: pAllowTransferable,
      };
      if (projectModalMode === 'create') {
        const created = await onCreateProject(payload);
        setSelectedProjectId(created.id);
        onToast(`Created ACES project "${created.name}".`);
      } else if (projectModalMode === 'edit' && activeProject) {
        await onUpdateProject(activeProject.id, payload);
        onToast(`Updated "${payload.name}" requirements (affected resumes flagged for regeneration).`);
      }
      setProjectModalMode('closed');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save project.', true);
    } finally {
      setSavingProject(false);
    }
  }

  function openBatchModal(preselectedIds?: string[], mode: BatchResumeMode = 'project') {
    if (!activeProject) return;
    const initialIds =
      preselectedIds && preselectedIds.length > 0
        ? preselectedIds
        : activeProject.assigned_employee_ids.length > 0
          ? activeProject.assigned_employee_ids.filter((id) => empMap.has(id))
          : [];
    setBatchMode(mode);
    setSelectedEmpIds(initialIds);
    setPreviews([]);
    setLatestBatchRun(null);
    setEditingDraftEmpId(null);
    setPreviewProgressText('');
    setCopiedOutputType(null);
    setBatchStep('select');
    setBatchModalOpen(true);
  }

  function applyPromptPreset(id: BatchPromptPreset['id']) {
    const preset = BATCH_PROMPT_PRESETS.find((p) => p.id === id) || BATCH_PROMPT_PRESETS[0];
    setPromptPresetId(preset.id);
    setPromptText(preset.prompt);
    setPromptAssignmentLabel(preset.assignment_label);
    setPromptSubmissionHeader(preset.submission_header);
    setPromptCompanyPoolText(preset.company_pool.join(', '));
    setPromptFilenamePattern(preset.filename_pattern);
    setPromptOnePageStrict(preset.one_page_strict);
  }

  function handlePromptTextChange(nextPrompt: string) {
    setPromptText(nextPrompt);
    const detected = parsePromptDirectives(nextPrompt);
    if (!promptAssignmentLabel.trim() && detected.assignment_label) {
      setPromptAssignmentLabel(detected.assignment_label);
    }
    if (!promptFilenamePattern.trim() && detected.filename_pattern) {
      setPromptFilenamePattern(detected.filename_pattern);
    }
    if (!promptCompanyPoolText.trim() && detected.company_pool.length > 0) {
      setPromptCompanyPoolText(detected.company_pool.join(', '));
    }
  }

  function handleAutoDetectFromPrompt() {
    const detected = parsePromptDirectives(promptText);
    if (detected.assignment_label) setPromptAssignmentLabel(detected.assignment_label);
    if (detected.submission_header) setPromptSubmissionHeader(detected.submission_header);
    if (detected.company_pool.length > 0) {
      setPromptCompanyPoolText(detected.company_pool.join(', '));
    }
    if (detected.filename_pattern) setPromptFilenamePattern(detected.filename_pattern);
    setPromptOnePageStrict(detected.one_page_strict || true);
    onToast('Auto-detected assignment, company pool, submission header, and filename format.');
  }

  function toggleEmpSelection(id: string) {
    setSelectedEmpIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function selectAllMatchingFilter() {
    const filteredIds = filteredBatchEmployees.map((e) => e.id);
    setSelectedEmpIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
  }

  async function runPreview(customSeed?: number) {
    if (!activeProject) return;
    const seedToUse = customSeed ?? previewSeed;

    if (batchMode === 'prompt') {
      if (!promptText.trim()) {
        onToast('Enter or load a master prompt before running Prompt Mode.', true);
        return;
      }
      const totalTargets = selectedEmpIds.length + parsedAdhocCount;
      if (totalTargets === 0) {
        onToast('Select at least one employee or paste verified resource records.', true);
        return;
      }

      const companyPool = parseListInput(promptCompanyPoolText);
      const CHUNK_SIZE = 3;
      const chunks: string[][] = [];
      for (let i = 0; i < selectedEmpIds.length; i += CHUNK_SIZE) {
        chunks.push(selectedEmpIds.slice(i, i + CHUNK_SIZE));
      }
      if (chunks.length === 0) {
        chunks.push([]);
      }

      setBuildingPreview(true);
      setPreviewProgressText(`Processing 0 / ${totalTargets} resources independently…`);
      try {
        const accumulated: ProjectResumeDraftPreview[] = [];
        let processedCount = 0;

        for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
          const chunkIds = chunks[cIdx];
          const res = await fetch(`/api/projects/${activeProject.id}/resumes/preview`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'prompt',
              employee_ids: chunkIds,
              custom_prompt: promptText.trim(),
              assignment_label: promptAssignmentLabel.trim(),
              submission_header: promptSubmissionHeader.trim() || 'Submitted by ACES Intelligence',
              company_pool: companyPool,
              filename_pattern: promptFilenamePattern.trim(),
              one_page_strict: promptOnePageStrict,
              pasted_resources_text: cIdx === 0 && pastedResourcesText.trim() ? pastedResourcesText.trim() : undefined,
              use_gemini: hasGeminiKey && promptUseGemini,
              randomize_design: randomizeDesign,
              randomize_experience: randomizeExperience,
              default_design: defaultDesign,
              seed: seedToUse + cIdx * 31,
            }),
          });
          const json = (await res.json()) as {
            previews?: ProjectResumeDraftPreview[];
            error?: string;
          };
          if (!res.ok || !json.previews) {
            throw new Error(json.error || `Prompt Mode preview failed (HTTP ${res.status})`);
          }
          accumulated.push(...json.previews);
          processedCount += chunkIds.length + (cIdx === 0 ? parsedAdhocCount : 0);
          setPreviewProgressText(
            `Processed ${Math.min(processedCount, totalTargets)} / ${totalTargets} resources independently…`
          );
        }

        setPreviews(accumulated);
        setEditingDraftEmpId(null);
        setCopiedOutputType(null);
        setBatchStep('preview');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Prompt Mode preview failed.', true);
      } finally {
        setBuildingPreview(false);
        setPreviewProgressText('');
      }
      return;
    }

    if (selectedEmpIds.length === 0) {
      onToast('Select at least one employee first.', true);
      return;
    }
    setBuildingPreview(true);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/resumes/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'project',
          employee_ids: selectedEmpIds,
          randomize_design: randomizeDesign,
          randomize_experience: randomizeExperience,
          default_design: defaultDesign,
          seed: seedToUse,
          use_ai_polish: useAiPolish,
        }),
      });
      const json = (await res.json()) as {
        previews?: ProjectResumeDraftPreview[];
        error?: string;
      };
      if (!res.ok || !json.previews) {
        throw new Error(json.error || `Preview failed (HTTP ${res.status})`);
      }
      setPreviews(json.previews);
      setEditingDraftEmpId(null);
      setCopiedOutputType(null);
      setBatchStep('preview');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Preview generation failed.', true);
    } finally {
      setBuildingPreview(false);
    }
  }

  async function handleGenerateBatch() {
    if (!activeProject || previews.length === 0) return;
    setGeneratingBatch(true);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/resumes/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: batchMode,
          prompt_excerpt: batchMode === 'prompt' ? promptText.slice(0, 400) : undefined,
          one_page_strict: batchMode === 'prompt' ? promptOnePageStrict : false,
          drafts: previews,
          randomize_design: randomizeDesign,
          randomize_experience: randomizeExperience,
          default_design: defaultDesign,
          seed: previewSeed,
        }),
      });
      const json = (await res.json()) as {
        batchRun?: ResumeBatchRun;
        error?: string;
      };
      if (!res.ok || !json.batchRun) {
        throw new Error(json.error || `Batch generation failed (HTTP ${res.status})`);
      }
      setLatestBatchRun(json.batchRun);
      setBatchStep('results');
      await onRefreshWorkspace();
      onToast(
        `Batch complete: ${json.batchRun.succeeded_count} PDF(s) finalized${
          json.batchRun.failed_count > 0 ? `, ${json.batchRun.failed_count} failed/flagged` : ''
        }.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch generation failed.', true);
    } finally {
      setGeneratingBatch(false);
    }
  }

  async function handleDownloadInstantZip() {
    if (!activeProject) return;
    const eligible = previews.filter((d) => !d.needs_review && d.ready_to_generate && d.resume_markdown.trim());
    if (eligible.length === 0) {
      onToast('No eligible CV drafts ready to zip (all items are flagged or empty).', true);
      return;
    }
    setDownloadingDraftZip(true);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/resumes/zip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drafts: eligible,
          archive_name: promptAssignmentLabel.trim() || activeProject.name,
        }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `ZIP export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = (promptAssignmentLabel.trim() || activeProject.name)
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');
      a.download = `${slug || 'ACES_Batch'}_CVs.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onToast(`Downloaded ZIP containing ${eligible.length} eligible CV PDF(s).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Instant ZIP download failed.', true);
    } finally {
      setDownloadingDraftZip(false);
    }
  }

  async function handleCopyBatchMarkdown(kind: 'all' | 'review') {
    const content =
      kind === 'review' ? formatNeedsReviewList(previews) : formatPromptBatchMarkdown(previews);
    if (!content.trim()) {
      onToast('Nothing available to copy.', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      setCopiedOutputType(kind);
      window.setTimeout(() => setCopiedOutputType(null), 2400);
      onToast(
        kind === 'review'
          ? 'Copied internal Needs Review list to clipboard.'
          : 'Copied eligible CVs + internal Needs Review list to clipboard.'
      );
    } catch {
      onToast('Clipboard permission denied in this browser.', true);
    }
  }

  async function handleRetryFailed(batchRun: ResumeBatchRun) {
    if (!activeProject) return;
    setGeneratingBatch(true);
    try {
      const res = await fetch(`/api/projects/${activeProject.id}/resumes/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          retry_batch_id: batchRun.id,
          randomize_design: randomizeDesign,
          randomize_experience: randomizeExperience,
          default_design: defaultDesign,
          seed: previewSeed + 1,
        }),
      });
      const json = (await res.json()) as { batchRun?: ResumeBatchRun; error?: string };
      if (!res.ok || !json.batchRun) {
        throw new Error(json.error || 'Retry failed.');
      }
      setLatestBatchRun(json.batchRun);
      await onRefreshWorkspace();
      onToast(
        `Retry finished: ${json.batchRun.succeeded_count} succeeded, ${json.batchRun.failed_count} failed.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Retry failed.', true);
    } finally {
      setGeneratingBatch(false);
    }
  }

  function updateDraftField(
    empId: string,
    patch: Partial<
      Pick<
        ProjectResumeDraftPreview,
        | 'headline'
        | 'target_role_label'
        | 'filename'
        | 'submission_header'
        | 'tailored_summary'
        | 'resume_markdown'
        | 'design_template'
        | 'experience_variant'
        | 'needs_review'
        | 'needs_review_reason'
        | 'ready_to_generate'
      >
    >
  ) {
    setPreviews((prev) =>
      prev.map((d) => (d.employee_id === empId ? { ...d, ...patch } : d))
    );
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
            <span className="kicker-muted">ADMIN PROJECT STAFFING /</span> PROJECTS &amp; BATCH RESUMES
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Project requirements &amp; <span className="serif">batch resume studio.</span>
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>
            Define target roles, skills, tools &amp; languages per ACES project — then select
            employees, randomize visual designs or experience framing, preview &amp; edit drafts, and
            export individual PDFs or full batch ZIPs.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={openCreateProjectModal}
          >
            <Plus size={14} /> New Project
          </button>
          {activeProject && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => openBatchModal(undefined, 'prompt')}
              >
                <Sparkles size={15} /> Prompt Mode Batch
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openBatchModal(undefined, 'project')}
              >
                <Layers size={15} /> Generate Resumes
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <section className="kpi-grid-4" style={{ marginBottom: 16 }}>
        <div className="kpi-card">
          <div className="kpi-label">ACES Projects</div>
          <div className="kpi-value mono">{stats.totalProjects}</div>
          <div className="kpi-sub">{stats.activeCount} active or staffing</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Talent Pool Indexed</div>
          <div className="kpi-value mono">{employees.length}</div>
          <div className="kpi-sub">
            {employees.filter((e) => (e.work_experiences || []).length > 0).length} with structured history
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Finalized Resumes</div>
          <div className="kpi-value mono" style={{ color: 'var(--ok)' }}>
            {stats.totalResumes}
          </div>
          <div className="kpi-sub">Versioned copies stored</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Needs Regeneration</div>
          <div
            className="kpi-value mono"
            style={{ color: stats.flaggedCount > 0 ? 'var(--warn)' : 'var(--ok)' }}
          >
            {stats.flaggedCount}
          </div>
          <div className="kpi-sub">
            {stats.flaggedCount > 0
              ? 'Profile or project updated since export'
              : 'All latest resumes up to date'}
          </div>
        </div>
      </section>

      {/* Main Two-Column Project Layout */}
      <div className="projects-layout-grid">
        {/* Left Rail: Projects List */}
        <aside className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="kicker">PROJECTS ({filteredProjects.length})</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={openCreateProjectModal}
            >
              <Plus size={13} /> Add
            </button>
          </div>

          <div className="search-input-wrap">
            <Search size={14} className="search-icon" />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Filter projects..."
              value={projectSearch}
              onChange={(e) => setProjectSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All ACES Project Types</option>
            {ACES_PROJECT_CATEGORY_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {filteredProjects.map((proj) => {
              const isSelected = activeProject?.id === proj.id;
              const badge = STATUS_BADGE[proj.status] || STATUS_BADGE.active;
              const count = projectResumes.filter((r) => r.project_id === proj.id).length;
              return (
                <button
                  key={proj.id}
                  type="button"
                  className={`project-list-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => setSelectedProjectId(proj.id)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                    <strong style={{ fontSize: 13.5, textAlign: 'left', color: 'var(--ink)' }}>
                      {proj.name}
                    </strong>
                    <span className={`pill ${badge.cls}`}>{badge.label}</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'left' }}>
                    {proj.target_role}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted-2)' }}>
                    <span>{ACES_PROJECT_PRESET_MAP[proj.project_category]?.label || 'Custom'}</span>
                    <span>{count} resumes</span>
                  </div>
                </button>
              );
            })}
            {filteredProjects.length === 0 && (
              <div className="empty-state" style={{ padding: 18 }}>
                <p style={{ margin: 0, fontSize: 12.5 }}>No matching projects.</p>
              </div>
            )}
          </div>
        </aside>

        {/* Right Detail Panel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {activeProject ? (
            <>
              {/* Project Requirements Card */}
              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="pill pill-blue">
                        {ACES_PROJECT_PRESET_MAP[activeProject.project_category]?.label || 'Custom'}
                      </span>
                      <span className={`pill ${(STATUS_BADGE[activeProject.status] || STATUS_BADGE.active).cls}`}>
                        {(STATUS_BADGE[activeProject.status] || STATUS_BADGE.active).label}
                      </span>
                      {activeProject.allow_transferable && (
                        <span className="pill pill-ok">Transferable Candidates Allowed</span>
                      )}
                    </div>
                    <h3 style={{ margin: '8px 0 4px', fontSize: 20, color: 'var(--ink)' }}>
                      {activeProject.name}
                    </h3>
                    <div style={{ fontSize: 13, color: 'var(--ink)', fontWeight: 600 }}>
                      Target Role: <span style={{ color: 'var(--blue)' }}>{activeProject.target_role}</span>
                      {activeProject.client_name ? (
                        <span style={{ color: 'var(--muted)', fontWeight: 400 }}>
                          {' '}
                          · {activeProject.client_name}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openEditProjectModal(activeProject)}
                    >
                      <Pencil size={13} /> Edit Requirements
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openBatchModal(undefined, 'prompt')}
                    >
                      <Sparkles size={14} /> Prompt Mode
                    </button>
                    {onCreateTeamCv && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onCreateTeamCv(activeProject.id)}
                      >
                        <Users size={14} /> Team CV
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openBatchModal(undefined, 'project')}
                    >
                      <Layers size={14} /> Generate Resumes
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={async () => {
                        if (!confirm(`Delete project "${activeProject.name}"? Finalized resume copies remain archived.`)) {
                          return;
                        }
                        await onDeleteProject(activeProject.id);
                        onToast(`Deleted project "${activeProject.name}".`);
                      }}
                      title="Delete project"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {activeProject.description && (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--ink)', lineHeight: 1.5 }}>
                    {activeProject.description}
                  </p>
                )}

                <div className="project-req-grid">
                  <div className="project-req-box">
                    <span className="kicker">REQUIRED SKILLS</span>
                    <div className="chip-group" style={{ marginTop: 6 }}>
                      {activeProject.required_skills.length > 0 ? (
                        activeProject.required_skills.map((s) => (
                          <span key={s} className="pill pill-blue">{s}</span>
                        ))
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>None specified</span>
                      )}
                    </div>
                  </div>

                  <div className="project-req-box">
                    <span className="kicker">REQUIRED LANGUAGES &amp; TOOLS</span>
                    <div className="chip-group" style={{ marginTop: 6 }}>
                      {activeProject.required_languages.map((l) => (
                        <span key={`${l.language}-${l.min_proficiency}`} className="pill pill-ok">
                          {l.language} ({l.min_proficiency})
                        </span>
                      ))}
                      {activeProject.required_tools.map((t) => (
                        <span key={t} className="pill pill-muted">Tool: {t}</span>
                      ))}
                      {activeProject.required_languages.length === 0 &&
                        activeProject.required_tools.length === 0 && (
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>None specified</span>
                        )}
                    </div>
                  </div>
                </div>

                {(activeProject.responsibilities.length > 0 ||
                  activeProject.relevant_qualifications.length > 0) && (
                  <div className="project-req-grid">
                    {activeProject.responsibilities.length > 0 && (
                      <div className="project-req-box">
                        <span className="kicker">KEY RESPONSIBILITIES</span>
                        <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color: 'var(--ink)' }}>
                          {activeProject.responsibilities.map((r, idx) => (
                            <li key={idx} style={{ marginBottom: 3 }}>{r}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {activeProject.relevant_qualifications.length > 0 && (
                      <div className="project-req-box">
                        <span className="kicker">RELEVANT QUALIFICATIONS</span>
                        <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5, color: 'var(--ink)' }}>
                          {activeProject.relevant_qualifications.map((q, idx) => (
                            <li key={idx} style={{ marginBottom: 3 }}>{q}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                <div style={{ fontSize: 11.5, color: 'var(--muted-2)' }}>
                  Requirements updated: {formatShortDate(activeProject.requirements_updated_at)}
                </div>
              </section>

              {/* Finalized Project Resumes Section */}
              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <span className="kicker">FINALIZED PROJECT RESUMES ({groupedActiveResumes.length} SPECIALISTS)</span>
                    <h4 style={{ margin: '2px 0 0', fontSize: 16 }}>
                      Ready-to-Download Resumes &amp; Version History
                    </h4>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {groupedActiveResumes.length > 0 && (
                      <a
                        className="btn btn-secondary btn-sm"
                        href={`/api/projects/${activeProject.id}/resumes/zip`}
                        download
                      >
                        <Archive size={14} /> Download Latest Batch ZIP
                      </a>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openBatchModal()}
                    >
                      <Plus size={14} /> New Batch Run
                    </button>
                  </div>
                </div>

                {groupedActiveResumes.length === 0 ? (
                  <div className="empty-state" style={{ padding: 24 }}>
                    <FolderKanban size={24} style={{ color: 'var(--muted-2)', marginBottom: 6 }} />
                    <p style={{ margin: '0 0 8px', fontWeight: 600 }}>
                      No project resumes generated for {activeProject.name} yet.
                    </p>
                    <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--muted)' }}>
                      Click &ldquo;Generate Resumes&rdquo; to select employees, preview tailored drafts,
                      optionally randomize layouts/experience, and export PDFs + ZIP.
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openBatchModal()}
                    >
                      <Layers size={14} /> Generate Resumes
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {groupedActiveResumes.map(({ employeeId, latest, olderVersions, freshness }) => {
                      const isExpanded = Boolean(expandedEmpHistory[employeeId]);
                      const designMeta = RESUME_DESIGN_TEMPLATES.find((t) => t.id === latest.design_template);
                      return (
                        <div key={employeeId} className="project-resume-card">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: 14.5, color: 'var(--ink)' }}>
                                  {latest.preferred_resume_name}
                                </strong>
                                <span className="pill pill-blue mono">v{latest.version}</span>
                                <span className={`pill ${latest.match_type === 'direct' ? 'pill-ok' : 'pill-warn'}`}>
                                  {latest.match_type === 'direct' ? 'Direct Fit' : 'Transferable Fit'} · {latest.match_score}%
                                </span>
                                {designMeta && (
                                  <span className="pill pill-muted">{designMeta.label}</span>
                                )}
                                {freshness.needs_regeneration && (
                                  <span className="pill pill-warn" title={freshness.reasons.join(' ')}>
                                    <AlertTriangle size={11} /> Needs Regeneration
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                                <strong>{latest.target_role_label}</strong> · File:{' '}
                                <span className="mono">{latest.filename}</span> · Generated{' '}
                                {formatShortDate(latest.generated_at)}
                              </div>
                              {freshness.needs_regeneration && (
                                <div style={{ fontSize: 11.5, color: 'var(--warn)', marginTop: 4 }}>
                                  {freshness.reasons.join(' ')}
                                </div>
                              )}
                            </div>

                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <a
                                className="btn btn-primary btn-sm"
                                href={`/api/project-resumes/${latest.id}/pdf`}
                                download={latest.filename}
                              >
                                <Download size={13} /> PDF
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
                                    headline: latest.headline,
                                    targetRoleLabel: latest.target_role_label,
                                    email: latest.visible_contact?.email,
                                    phone: latest.visible_contact?.phone,
                                    location: latest.visible_contact?.location,
                                    linkedinUrl: latest.visible_contact?.linkedin_url,
                                    portfolioUrl: latest.visible_contact?.portfolio_url,
                                    projectLabel: latest.project_name,
                                    resumeMarkdown: latest.resume_markdown,
                                    designTemplate: latest.design_template,
                                  })
                                }
                              >
                                <Printer size={13} /> Print
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => openBatchModal([employeeId])}
                                title="Generate a fresh updated version for this employee"
                              >
                                <RefreshCw size={13} /> Regenerate
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => onOpenEmployee(employeeId)}
                              >
                                Master Profile
                              </button>
                            </div>
                          </div>

                          {olderVersions.length > 0 && (
                            <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--line)' }}>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ padding: '2px 6px', fontSize: 11.5 }}
                                onClick={() =>
                                  setExpandedEmpHistory((prev) => ({
                                    ...prev,
                                    [employeeId]: !isExpanded,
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
                                        gap: 8,
                                        padding: '6px 10px',
                                        borderRadius: 8,
                                        background: 'var(--bg)',
                                        fontSize: 12,
                                      }}
                                    >
                                      <span>
                                        <strong className="mono">v{old.version}</strong> ·{' '}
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
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Recent Batch Runs for Failed Retry & Archive Download */}
              {batchRunsForActive.length > 0 && (
                <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <span className="kicker">RECENT BATCH GENERATION RUNS</span>
                  {batchRunsForActive.slice(0, 5).map((run) => (
                    <div
                      key={run.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                        padding: '10px 12px',
                        border: '1px solid var(--line)',
                        borderRadius: 10,
                      }}
                    >
                      <div style={{ fontSize: 12.5 }}>
                        <strong>{formatShortDate(run.created_at)}</strong>
                        {run.mode === 'prompt' && (
                          <span className="pill pill-blue" style={{ marginLeft: 6 }}>
                            Prompt Mode
                          </span>
                        )}
                        {' '}· {run.succeeded_count}/{run.total_count} succeeded
                        {run.failed_count > 0 && (
                          <span className="pill pill-danger" style={{ marginLeft: 8 }}>
                            {run.failed_count} failed/flagged
                          </span>
                        )}
                        {run.needs_review_items && run.needs_review_items.length > 0 && (
                          <span className="pill pill-warn" style={{ marginLeft: 6 }}>
                            {run.needs_review_items.length} Needs Review
                          </span>
                        )}
                        {(run.randomize_design || run.randomize_experience) && (
                          <span className="pill pill-muted" style={{ marginLeft: 6 }}>
                            Randomized{' '}
                            {[
                              run.randomize_design ? 'Design' : '',
                              run.randomize_experience ? 'Experience' : '',
                            ]
                              .filter(Boolean)
                              .join(' + ')}
                          </span>
                        )}
                        {run.needs_review_items && run.needs_review_items.length > 0 && (
                          <div style={{ marginTop: 6, fontSize: 11.5, color: 'var(--warn)' }}>
                            <strong>Internal Needs Review:</strong>{' '}
                            {run.needs_review_items
                              .map((nr) => `${nr.resource_id} (${nr.employee_name}): ${nr.gap}`)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        {run.succeeded_count > 0 && (
                          <a
                            className="btn btn-secondary btn-sm"
                            href={`/api/projects/${activeProject.id}/resumes/zip?batchId=${run.id}`}
                            download
                          >
                            <Archive size={13} /> Batch ZIP
                          </a>
                        )}
                        {run.failed_count > 0 && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={generatingBatch}
                            onClick={() => handleRetryFailed(run)}
                          >
                            <RefreshCw size={13} /> Retry Failed ({run.failed_count})
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </section>
              )}
            </>
          ) : (
            <div className="card card-pad empty-state">
              <Briefcase size={28} style={{ color: 'var(--muted-2)', marginBottom: 8 }} />
              <p style={{ margin: '0 0 10px' }}>Create your first ACES project to begin batch resume generation.</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={openCreateProjectModal}>
                <Plus size={14} /> New Project
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ==================== MODAL: CREATE / EDIT PROJECT ==================== */}
      {projectModalMode !== 'closed' && (
        <div className="overlay" onClick={() => setProjectModalMode('closed')}>
          <div
            className="modal modal-lg"
            role="dialog"
            aria-modal="true"
            aria-label="Project Requirements"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <span className="kicker">ACES PROJECT REQUIREMENTS</span>
                <h3 style={{ margin: '2px 0 0' }}>
                  {projectModalMode === 'create' ? 'New Project Profile' : `Edit ${activeProject?.name}`}
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setProjectModalMode('closed')}
                aria-label="Close modal"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSaveProject}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="grid-2">
                <div className="field">
                  <label className="label">Project Name *</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g. CMOS Speech Evaluation Q1"
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label">ACES Project Category (Auto-fills Template)</label>
                  <select
                    className="select"
                    value={pCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value as AcesProjectCategory;
                      if (projectModalMode === 'create') {
                        applyCategoryPreset(nextCat);
                      } else {
                        setPCategory(nextCat);
                      }
                    }}
                  >
                    {ACES_PROJECT_CATEGORY_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label className="label">Target Role *</label>
                  <input
                    className="input"
                    required
                    placeholder="e.g. Paired Speech Comparison Evaluator (CMOS)"
                    value={pTargetRole}
                    onChange={(e) => setPTargetRole(e.target.value)}
                  />
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label className="label">Project Status</label>
                    <select
                      className="select"
                      value={pStatus}
                      onChange={(e) => setPStatus(e.target.value as ResumeProject['status'])}
                    >
                      <option value="active">Active</option>
                      <option value="staffing">Staffing</option>
                      <option value="scoping">Scoping</option>
                      <option value="completed">Completed</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                  <div className="field">
                    <label className="label">Client / Pod Label</label>
                    <input
                      className="input"
                      placeholder="e.g. Speech AI Partner"
                      value={pClientName}
                      onChange={(e) => setPClientName(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label className="label">Link CRM Lead Company (Optional)</label>
                  <select
                    className="select"
                    value={pCompanyId}
                    onChange={(e) => {
                      setPCompanyId(e.target.value);
                      const comp = companies.find((c) => c.id === e.target.value);
                      if (comp && !pClientName.trim()) setPClientName(comp.name);
                    }}
                  >
                    <option value="">— None —</option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="label">Link Partner Account (Optional)</label>
                  <select
                    className="select"
                    value={pPartnerId}
                    onChange={(e) => setPPartnerId(e.target.value)}
                  >
                    <option value="">— None —</option>
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>{p.partner_name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label className="label">Project Description &amp; Evaluation Scope</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 70 }}
                  value={pDescription}
                  onChange={(e) => setPDescription(e.target.value)}
                />
              </div>

              <div className="grid-2">
                <div className="field">
                  <label className="label">Required Skills (comma separated)</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 68 }}
                    placeholder="CMOS Paired Speech Comparisons, Written Comparative Justifications..."
                    value={pReqSkills}
                    onChange={(e) => setPReqSkills(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label">Required Tools (comma separated)</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 68 }}
                    placeholder="Praat, Audacity, Aegisub..."
                    value={pReqTools}
                    onChange={(e) => setPReqTools(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label className="label">Responsibilities (one per line)</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 82 }}
                    value={pResponsibilities}
                    onChange={(e) => setPResponsibilities(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label">Relevant Qualifications (one per line)</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 82 }}
                    value={pQualifications}
                    onChange={(e) => setPQualifications(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="label">Required Languages &amp; Minimum Proficiency</label>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setPLanguages((prev) => [
                        ...prev,
                        { language: '', min_proficiency: 'Fluent (C2)' },
                      ])
                    }
                  >
                    <Plus size={12} /> Add Language
                  </button>
                </div>
                {pLanguages.map((lang, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                    <input
                      className="input"
                      placeholder="Language (e.g. Tagalog, English, Japanese)"
                      value={lang.language}
                      onChange={(e) =>
                        setPLanguages((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, language: e.target.value } : item))
                        )
                      }
                    />
                    <select
                      className="select"
                      value={lang.min_proficiency}
                      onChange={(e) =>
                        setPLanguages((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, min_proficiency: e.target.value } : item
                          )
                        )
                      }
                    >
                      {LANGUAGE_PROFICIENCY_OPTIONS.map((lvl) => (
                        <option key={lvl} value={lvl}>{lvl}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setPLanguages((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={pAllowTransferable}
                  onChange={(e) => setPAllowTransferable(e.target.checked)}
                />
                Allow candidates with transferable experience (labeled transparently as Target Project Role)
              </label>
              </div>

              <div className="modal-foot" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => applyCategoryPreset(pCategory)}
                >
                  Reset to Category Preset
                </button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setProjectModalMode('closed')}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={savingProject}>
                    {savingProject ? 'Saving...' : projectModalMode === 'create' ? 'Create Project' : 'Save Requirements'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: BATCH RESUME GENERATOR ==================== */}
      {batchModalOpen && activeProject && (
        <div className="overlay" onClick={() => setBatchModalOpen(false)}>
          <div
            className="modal modal-xl"
            role="dialog"
            aria-modal="true"
            aria-label="Batch Resume Generator"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="kicker">BATCH RESUME GENERATOR · {activeProject.name}</span>
                  <span className={`pill ${batchMode === 'prompt' ? 'pill-blue' : 'pill-muted'}`}>
                    {batchMode === 'prompt' ? 'Prompt Mode' : 'Standard Mode'}
                  </span>
                  <div className="chip-group" style={{ gap: 4 }}>
                    <span className={`pill ${batchStep === 'select' ? 'pill-blue' : 'pill-muted'}`}>
                      1. Select
                    </span>
                    <span className={`pill ${batchStep === 'preview' ? 'pill-blue' : 'pill-muted'}`}>
                      2. Preview &amp; Edit
                    </span>
                    <span className={`pill ${batchStep === 'results' ? 'pill-blue' : 'pill-muted'}`}>
                      3. Results
                    </span>
                  </div>
                </div>
                <h3 style={{ margin: '4px 0 0' }}>
                  {batchStep === 'select' &&
                    (batchMode === 'prompt'
                      ? 'Step 1: Prompt & Resource Selection (Per-Resource Batch)'
                      : 'Step 1: Select Employees & Variation Options')}
                  {batchStep === 'preview' && `Step 2: Preview & Edit CV Drafts (${previews.length})`}
                  {batchStep === 'results' && 'Step 3: Batch Results, Individual PDFs & ZIP Export'}
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setBatchModalOpen(false)}
                aria-label="Close modal"
              >
                <X size={17} />
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Step 1: Mode Switcher, Prompt Config (if Prompt Mode), Variation Controls & Selector */}
              {batchStep === 'select' && (
                <>
                  {/* Mode Switcher */}
                  <div className="seg" role="tablist" aria-label="Batch Generation Mode" style={{ alignSelf: 'flex-start' }}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={batchMode === 'project'}
                      className={`seg-btn ${batchMode === 'project' ? 'active' : ''}`}
                      onClick={() => setBatchMode('project')}
                    >
                      <Layers size={13} /> Standard Project Requirements
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={batchMode === 'prompt'}
                      className={`seg-btn ${batchMode === 'prompt' ? 'active' : ''}`}
                      onClick={() => setBatchMode('prompt')}
                    >
                      <Sparkles size={13} /> Prompt Mode (Custom Prompt Batch)
                    </button>
                  </div>

                  {batchMode === 'prompt' && (
                    <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12, borderColor: 'rgba(21, 72, 237, 0.25)', background: '#f8faff' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div>
                          <span className="kicker">PROMPT MODE MASTER BRIEF</span>
                          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>
                            Processes each resource independently (one resource per AI request), intersects any company pool strictly against confirmed employee history, and keeps internal Needs Review flags outside client CV text.
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <select
                            className="select"
                            aria-label="Prompt Mode Preset"
                            style={{ width: 'auto', minWidth: 230, fontSize: 12 }}
                            value={promptPresetId}
                            onChange={(e) => applyPromptPreset(e.target.value as BatchPromptPreset['id'])}
                          >
                            {BATCH_PROMPT_PRESETS.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                Preset: {preset.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={handleAutoDetectFromPrompt}
                            title="Re-parse assignment, company pool, submission header & filename pattern from your prompt"
                          >
                            Auto-Detect Settings
                          </button>
                        </div>
                      </div>

                      <div className="field" style={{ margin: 0 }}>
                        <label className="label">Master Batch Prompt *</label>
                        <textarea
                          className="textarea"
                          style={{ minHeight: 155, fontSize: 12.5, lineHeight: 1.48 }}
                          placeholder="Paste your batch CV generation prompt here..."
                          value={promptText}
                          onChange={(e) => handlePromptTextChange(e.target.value)}
                        />
                      </div>

                      <div className="grid-2" style={{ gap: 10 }}>
                        <div className="field" style={{ margin: 0 }}>
                          <label className="label" style={{ fontSize: 11.5 }}>Assignment Label</label>
                          <input
                            className="input"
                            placeholder="e.g. VerboLabs education localization"
                            value={promptAssignmentLabel}
                            onChange={(e) => setPromptAssignmentLabel(e.target.value)}
                          />
                        </div>
                        <div className="field" style={{ margin: 0 }}>
                          <label className="label" style={{ fontSize: 11.5 }}>Submission Header</label>
                          <input
                            className="input"
                            placeholder="e.g. Submitted by ACES Intelligence"
                            value={promptSubmissionHeader}
                            onChange={(e) => setPromptSubmissionHeader(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="grid-2" style={{ gap: 10 }}>
                        <div className="field" style={{ margin: 0 }}>
                          <label className="label" style={{ fontSize: 11.5 }}>
                            Filename Pattern <span style={{ fontWeight: 400, color: 'var(--muted)' }}>(tokens: [ResourceID], [FirstName], [LastName], [FullName])</span>
                          </label>
                          <input
                            className="input mono"
                            placeholder="e.g. ACES-VerboLabs-[ResourceID]-CV"
                            value={promptFilenamePattern}
                            onChange={(e) => setPromptFilenamePattern(e.target.value)}
                          />
                        </div>
                        <div className="field" style={{ margin: 0 }}>
                          <label className="label" style={{ fontSize: 11.5 }}>
                            Company Pool (comma-separated, intersected strictly per candidate)
                          </label>
                          <input
                            className="input"
                            placeholder="RWS, Appen, Remotasks, Outlier, Mercor..."
                            value={promptCompanyPoolText}
                            onChange={(e) => setPromptCompanyPoolText(e.target.value)}
                          />
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5 }}>
                          <input
                            type="checkbox"
                            checked={promptOnePageStrict}
                            onChange={(e) => setPromptOnePageStrict(e.target.checked)}
                          />
                          <span><strong>One-Page English CV</strong> layout</span>
                        </label>
                        {hasGeminiKey && (
                          <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5 }}>
                            <input
                              type="checkbox"
                              checked={promptUseGemini}
                              onChange={(e) => setPromptUseGemini(e.target.checked)}
                            />
                            <span>
                              <Sparkles size={12} style={{ verticalAlign: '-2px' }} /> <strong>Use Gemini AI</strong> (1 resource per call, zero fabrication guard)
                            </span>
                          </label>
                        )}
                      </div>

                      {/* Optional Pasted Resource Records */}
                      <div style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '2px 6px' }}
                          onClick={() => setShowPastedRecords((v) => !v)}
                        >
                          {showPastedRecords ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          Paste Verified Resource Records (Optional)
                          {parsedAdhocCount > 0 && (
                            <span className="pill pill-blue" style={{ marginLeft: 6 }}>
                              {parsedAdhocCount} parsed
                            </span>
                          )}
                        </button>
                        {showPastedRecords && (
                          <div className="field" style={{ marginTop: 8, marginBottom: 0 }}>
                            <textarea
                              className="textarea mono"
                              style={{ minHeight: 115, fontSize: 11.8 }}
                              placeholder={`Resource ID: RES-01\nDisplay Name: Maria Santos\nLanguages: Filipino/Tagalog (Native), English (Fluent C2)\nExperience:\n- Bilingual Proofreader — Appen (2023-02 – Present): Proofread Filipino educational modules.\n---\nResource ID: RES-02\n...`}
                              value={pastedResourcesText}
                              onChange={(e) => setPastedResourcesText(e.target.value)}
                            />
                            <span className="hint">
                              Separate multiple candidate records with <code>---</code> or repeated <code>Resource ID:</code> blocks. Pasted records can be previewed, copied as Markdown, or exported as an Instant ZIP without saving into the database.
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {buildingPreview && previewProgressText && (
                    <div className="banner banner-info" style={{ padding: '10px 14px', fontSize: 12.5 }}>
                      <RefreshCw size={14} className="spin" style={{ flexShrink: 0 }} />
                      <span>{previewProgressText}</span>
                    </div>
                  )}

                  <div className="ai-form-card" style={{ padding: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <strong style={{ fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Shuffle size={14} /> Batch Design &amp; Experience Variation Controls
                      </strong>
                      <span className="pill pill-blue">
                        {selectedEmpIds.length} DB employee(s)
                        {batchMode === 'prompt' && parsedAdhocCount > 0
                          ? ` + ${parsedAdhocCount} pasted`
                          : ''}{' '}
                        selected
                      </span>
                    </div>

                    <div className="grid-3" style={{ gap: 10 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={randomizeDesign}
                          onChange={(e) => setRandomizeDesign(e.target.checked)}
                        />
                        <span>
                          <strong>Randomize PDF Design</strong> across batch (5 themes)
                        </span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={randomizeExperience}
                          onChange={(e) => setRandomizeExperience(e.target.checked)}
                        />
                        <span>
                          <strong>
                            {batchMode === 'prompt'
                              ? 'Seeded Pool Selection & Role Ordering'
                              : 'Randomize Experience Ordering & Framing'}
                          </strong>{' '}
                          (strictly grounded)
                        </span>
                      </label>
                      <div className="field" style={{ margin: 0 }}>
                        <label className="label" style={{ fontSize: 11 }}>
                          {randomizeDesign ? 'Fallback / Base Design' : 'Design Template'}
                        </label>
                        <select
                          className="select"
                          value={defaultDesign}
                          onChange={(e) => setDefaultDesign(e.target.value as ResumeDesignTemplate)}
                        >
                          {RESUME_DESIGN_TEMPLATES.map((t) => (
                            <option key={t.id} value={t.id}>{t.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {hasGeminiKey && batchMode === 'project' && (
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                        <input
                          type="checkbox"
                          checked={useAiPolish}
                          onChange={(e) => setUseAiPolish(e.target.checked)}
                        />
                        <span>
                          <Sparkles size={12} style={{ verticalAlign: '-2px' }} /> Optional Gemini AI wording polish (zero fabrication enforced)
                        </span>
                      </label>
                    )}
                  </div>

                  {/* Filter toolbar */}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <div className="search-input-wrap" style={{ flex: '1 1 200px' }}>
                      <Search size={14} className="search-icon" />
                      <input
                        className="input"
                        style={{ paddingLeft: 32 }}
                        placeholder="Filter by name, skill, tool, language..."
                        value={empSearch}
                        onChange={(e) => setEmpSearch(e.target.value)}
                      />
                    </div>
                    <select
                      className="select"
                      style={{ width: 'auto', minWidth: 140 }}
                      value={empDomainFilter}
                      onChange={(e) => setEmpDomainFilter(e.target.value)}
                    >
                      <option value="all">All Domains</option>
                      {availableDomains.map((d) => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    <select
                      className="select"
                      style={{ width: 'auto', minWidth: 130 }}
                      value={empLangFilter}
                      onChange={(e) => setEmpLangFilter(e.target.value)}
                    >
                      <option value="all">All Languages</option>
                      {availableLanguages.map((l) => (
                        <option key={l} value={l}>{l}</option>
                      ))}
                    </select>
                    <select
                      className="select"
                      style={{ width: 'auto', minWidth: 130 }}
                      value={empAvailFilter}
                      onChange={(e) => setEmpAvailFilter(e.target.value)}
                    >
                      <option value="all">All Availability</option>
                      <option value="available">Available</option>
                      <option value="assigned">Assigned</option>
                      <option value="on_project">On Project</option>
                    </select>
                    <select
                      className="select"
                      style={{ width: 'auto', minWidth: 150 }}
                      value={empHistoryFilter}
                      onChange={(e) =>
                        setEmpHistoryFilter(e.target.value as 'all' | 'confirmed_work' | 'stale_only')
                      }
                    >
                      <option value="all">All Employees</option>
                      <option value="confirmed_work">Confirmed History Only</option>
                      <option value="stale_only">Needs Regeneration</option>
                    </select>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      Showing {filteredBatchEmployees.length} of {employees.length} employees
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={selectAllMatchingFilter}
                      >
                        <Users size={13} /> Select All Matching Filter ({filteredBatchEmployees.length})
                      </button>
                      {selectedEmpIds.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setSelectedEmpIds([])}
                        >
                          Clear Selected
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="card">
                    <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}>
                      <table className="data-table" style={{ fontSize: 12.5 }}>
                        <thead>
                          <tr>
                            <th style={{ width: 38 }}>
                              <input
                                type="checkbox"
                                aria-label="Select all visible matching employees"
                                checked={
                                  filteredBatchEmployees.length > 0 &&
                                  filteredBatchEmployees.every((e) => selectedEmpIds.includes(e.id))
                                }
                                onChange={() => {
                                  const filteredSet = new Set(filteredBatchEmployees.map((e) => e.id));
                                  if (
                                    filteredBatchEmployees.length > 0 &&
                                    filteredBatchEmployees.every((e) => selectedEmpIds.includes(e.id))
                                  ) {
                                    setSelectedEmpIds((prev) => prev.filter((id) => !filteredSet.has(id)));
                                  } else {
                                    selectAllMatchingFilter();
                                  }
                                }}
                              />
                            </th>
                            <th>Employee</th>
                            <th>Domain</th>
                            <th>Confirmed Roles</th>
                            <th>Languages &amp; Tools</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredBatchEmployees.length === 0 ? (
                            <tr>
                              <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>
                                No employees match the current filter criteria.
                              </td>
                            </tr>
                          ) : (
                            filteredBatchEmployees.map((emp) => {
                              const checked = selectedEmpIds.includes(emp.id);
                              const workCount = (emp.work_experiences || []).filter(
                                (w) => w.confirmed !== false
                              ).length;
                              const noHistory =
                                workCount === 0 && !emp.resume_text.trim() && emp.skills.length === 0;
                              const existingEntry = groupedActiveResumes.find(
                                (g) => g.employeeId === emp.id
                              );
                              const needsRegen = Boolean(existingEntry?.freshness.needs_regeneration);
                              const availBadge =
                                emp.availability === 'available'
                                  ? 'pill-ok'
                                  : emp.availability === 'assigned'
                                    ? 'pill-blue'
                                    : 'pill-warn';
                              return (
                                <tr
                                  key={emp.id}
                                  className={`clickable ${checked ? 'row-selected' : ''}`}
                                  onClick={() => toggleEmpSelection(emp.id)}
                                >
                                  <td onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="checkbox"
                                      aria-label={`Select ${emp.preferred_resume_name || emp.full_name}`}
                                      checked={checked}
                                      onChange={() => toggleEmpSelection(emp.id)}
                                    />
                                  </td>
                                  <td>
                                    <strong style={{ color: 'var(--ink)' }}>
                                      {emp.preferred_resume_name || emp.full_name}
                                    </strong>
                                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                                      {emp.role_title || 'Specialist'} · <span className="mono">{emp.email}</span>
                                    </div>
                                    {batchMode === 'prompt' && (
                                      <div style={{ marginTop: 3 }}>
                                        <span className="pill pill-muted mono" style={{ fontSize: 10 }}>
                                          Resource ID: {getResourceCode(emp.id)}
                                        </span>
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    <span className="pill pill-muted">{emp.domain || 'General'}</span>
                                  </td>
                                  <td>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                                      <span className="mono">{workCount} confirmed</span>
                                      {noHistory && (
                                        <span className="pill pill-danger" style={{ fontSize: 10 }}>
                                          Missing work/resume data
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td style={{ maxWidth: 260 }}>
                                    <div style={{ fontSize: 11.5, color: 'var(--ink)' }}>
                                      <strong>Lang:</strong>{' '}
                                      {(emp.languages || [])
                                        .map((l) => `${l.language} (${l.proficiency})`)
                                        .join(', ') || 'None'}
                                    </div>
                                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                                      <strong>Tools:</strong> {emp.tools.join(', ') || 'None'}
                                    </div>
                                  </td>
                                  <td>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                                      <span className={`pill ${availBadge}`} style={{ textTransform: 'capitalize' }}>
                                        {emp.availability.replace('_', ' ')}
                                      </span>
                                      {existingEntry && (
                                        <span className={`pill ${needsRegen ? 'pill-warn' : 'pill-muted'}`} style={{ fontSize: 10 }}>
                                          {needsRegen ? 'Needs Regen' : `v${existingEntry.latest.version} Ready`}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              {/* Step 2: Per-Employee Previews & Draft Overrides Table */}
              {batchStep === 'preview' && (() => {
                const eligibleDrafts = previews.filter(
                  (d) => !d.needs_review && d.ready_to_generate && Boolean(d.resume_markdown.trim())
                );
                const needsReviewDrafts = previews.filter((d) => Boolean(d.needs_review));
                const hasPromptItems = batchMode === 'prompt' || previews.some((d) => Boolean(d.prompt_mode));

                return (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      {hasPromptItems
                        ? `Eligible CVs: ${eligibleDrafts.length} · Flagged Needs Review: ${needsReviewDrafts.length}. Internal flags stay strictly outside client-facing CV text and PDF exports.`
                        : 'Inspect target roles, confirmed experiences, missing requirement flags, and design/experience variations before generating PDFs. Draft edits stay strictly isolated to this project version.'}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {hasPromptItems && (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={downloadingDraftZip || eligibleDrafts.length === 0}
                            onClick={handleDownloadInstantZip}
                          >
                            <Archive size={13} />{' '}
                            {downloadingDraftZip
                              ? 'Building ZIP…'
                              : `Download Eligible ZIP (${eligibleDrafts.length})`}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleCopyBatchMarkdown('all')}
                          >
                            {copiedOutputType === 'all' ? <Check size={13} /> : <Copy size={13} />}{' '}
                            {copiedOutputType === 'all' ? 'Copied Markdown' : 'Copy All (.md)'}
                          </button>
                        </>
                      )}
                      {(randomizeDesign || randomizeExperience) && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={buildingPreview}
                          onClick={() => {
                            const nextSeed = previewSeed + 17;
                            setPreviewSeed(nextSeed);
                            runPreview(nextSeed);
                          }}
                        >
                          <Shuffle size={13} /> Re-roll Randomization
                        </button>
                      )}
                    </div>
                  </div>

                  {needsReviewDrafts.length > 0 && (
                    <div className="banner banner-warn" style={{ flexDirection: 'column', gap: 6, alignItems: 'stretch' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                          <strong>
                            Internal Only — Needs Review ({needsReviewDrafts.length}) · Kept Outside Client CVs
                          </strong>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleCopyBatchMarkdown('review')}
                        >
                          {copiedOutputType === 'review' ? <Check size={12} /> : <Copy size={12} />}{' '}
                          {copiedOutputType === 'review' ? 'Copied' : 'Copy Needs Review List'}
                        </button>
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 20, fontSize: 12 }}>
                        {needsReviewDrafts.map((nr) => (
                          <li key={nr.employee_id}>
                            <strong className="mono">{nr.resource_id || getResourceCode(nr.employee_id)}</strong>{' '}
                            ({nr.preferred_resume_name}): {nr.needs_review_reason || nr.error || 'Insufficient verified evidence.'}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="card">
                    <div className="table-wrap" style={{ maxHeight: 440, overflowY: 'auto' }}>
                      <table className="data-table" style={{ fontSize: 12.5 }}>
                        <thead>
                          <tr>
                            <th>Resource &amp; Proposed Role</th>
                            <th>Eligibility &amp; Pool Match</th>
                            <th>Selected Experience</th>
                            <th>Design &amp; Framing</th>
                            <th style={{ width: 170 }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {previews.map((draft) => {
                            const isEditing = editingDraftEmpId === draft.employee_id;
                            const visibleContactNames = Object.entries(draft.visible_contact)
                              .filter(([, v]) => Boolean(v))
                              .map(([k]) => k.replace('_url', ''))
                              .join(', ');
                            return (
                              <React.Fragment key={draft.employee_id}>
                                <tr className={!draft.ready_to_generate || draft.needs_review ? 'row-failed' : undefined}>
                                  <td style={{ minWidth: 220 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                      <strong style={{ fontSize: 13.5, color: 'var(--ink)' }}>
                                        {draft.preferred_resume_name}
                                      </strong>
                                      {draft.resource_id && (
                                        <span className="pill pill-muted mono" style={{ fontSize: 10 }}>
                                          {draft.resource_id}
                                        </span>
                                      )}
                                      {draft.is_adhoc && (
                                        <span className="pill pill-blue" style={{ fontSize: 10 }}>
                                          Pasted
                                        </span>
                                      )}
                                    </div>
                                    <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--blue)', marginTop: 2 }}>
                                      {draft.target_role_label}
                                    </div>
                                    {draft.submission_header && (
                                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>
                                        {draft.submission_header}
                                      </div>
                                    )}
                                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>
                                      {draft.filename}
                                    </div>
                                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                                      Approved contacts: {visibleContactNames || 'None'}
                                    </div>
                                  </td>
                                  <td style={{ minWidth: 200 }}>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                                      {draft.needs_review ? (
                                        <span className="pill pill-warn">Needs Review (Excluded)</span>
                                      ) : (
                                        <span className={`pill ${draft.match_type === 'direct' ? 'pill-ok' : 'pill-warn'}`}>
                                          {draft.match_type === 'direct' ? 'Direct Match' : 'Transferable'} · {draft.match_score}%
                                        </span>
                                      )}
                                      {!draft.needs_review && !draft.ready_to_generate && (
                                        <span className="pill pill-danger">Will Fail (Incomplete Profile)</span>
                                      )}
                                      {draft.prompt_mode && (
                                        <span className={`pill ${draft.company_pool_matches?.length ? 'pill-blue' : 'pill-muted'}`} style={{ fontSize: 10.5 }}>
                                          {draft.company_pool_matches?.length
                                            ? `Pool Match: ${draft.company_pool_matches.join(', ')}`
                                            : '0 company pool matches'}
                                        </span>
                                      )}
                                      {draft.missing_details.length > 0 && (
                                        <div style={{ fontSize: 11, color: 'var(--warn)' }}>
                                          <strong>Omitted missing:</strong>{' '}
                                          {draft.missing_details.map((m) => m.item).join(', ')}
                                        </div>
                                      )}
                                      {(draft.needs_review_reason || draft.error) && (
                                        <div style={{ fontSize: 11, color: 'var(--danger)' }}>
                                          {draft.needs_review_reason || draft.error}
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td style={{ minWidth: 220 }}>
                                    {draft.selected_experiences.length > 0 ? (
                                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                        {draft.selected_experiences.slice(0, 3).map((exp) => (
                                          <div key={exp.id} style={{ fontSize: 11.5 }}>
                                            <strong>{exp.role_title}</strong> — {exp.company_name}
                                            {exp.date_range ? ` (${exp.date_range})` : ''}
                                          </div>
                                        ))}
                                        {draft.omitted_experiences.length > 0 && (
                                          <div style={{ fontSize: 11, color: 'var(--muted-2)' }}>
                                            +{draft.omitted_experiences.length} off-domain/extra role(s) omitted
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>None</span>
                                    )}
                                  </td>
                                  <td style={{ minWidth: 185 }}>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                      <select
                                        className="select"
                                        style={{ fontSize: 11.5, padding: '4px 8px' }}
                                        aria-label={`Design template for ${draft.preferred_resume_name}`}
                                        value={draft.design_template}
                                        onChange={(e) =>
                                          updateDraftField(draft.employee_id, {
                                            design_template: e.target.value as ResumeDesignTemplate,
                                          })
                                        }
                                      >
                                        {RESUME_DESIGN_TEMPLATES.map((t) => (
                                          <option key={t.id} value={t.id}>{t.label}</option>
                                        ))}
                                      </select>
                                      <select
                                        className="select"
                                        style={{ fontSize: 11.5, padding: '4px 8px' }}
                                        aria-label={`Experience framing for ${draft.preferred_resume_name}`}
                                        value={draft.experience_variant}
                                        onChange={(e) =>
                                          updateDraftField(draft.employee_id, {
                                            experience_variant: e.target.value as ResumeExperienceVariant,
                                          })
                                        }
                                      >
                                        {RESUME_EXPERIENCE_VARIANTS.map((v) => (
                                          <option key={v.id} value={v.id}>{v.label}</option>
                                        ))}
                                      </select>
                                    </div>
                                  </td>
                                  <td>
                                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        disabled={!draft.ready_to_generate || Boolean(draft.needs_review) || !draft.resume_markdown.trim()}
                                        onClick={() =>
                                          openPdfPreviewTab({
                                            fullName: draft.preferred_resume_name,
                                            headline: draft.headline,
                                            targetRoleLabel: draft.target_role_label,
                                            email: draft.visible_contact?.email,
                                            phone: draft.visible_contact?.phone,
                                            location: draft.visible_contact?.location,
                                            linkedinUrl: draft.visible_contact?.linkedin_url,
                                            portfolioUrl: draft.visible_contact?.portfolio_url,
                                            projectLabel: draft.project_name,
                                            resumeMarkdown: draft.resume_markdown,
                                            designTemplate: draft.design_template,
                                            customFilename: draft.filename,
                                            submissionHeader: draft.submission_header,
                                            compactOnePage: draft.one_page_strict,
                                          })
                                        }
                                      >
                                        <Eye size={12} /> Preview PDF
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() =>
                                          setEditingDraftEmpId(isEditing ? null : draft.employee_id)
                                        }
                                      >
                                        <Pencil size={12} /> {isEditing ? 'Close Editor' : 'Edit Draft'}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                                {isEditing && (
                                  <tr key={`${draft.employee_id}-editor`}>
                                    <td colSpan={5} style={{ background: '#fafbfe', padding: 14 }}>
                                      <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--blue)', background: '#fff', display: 'flex', flexDirection: 'column', gap: 10 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                          <div style={{ fontSize: 11.5, color: 'var(--blue)', fontWeight: 600 }}>
                                            Draft Override — Changes affect ONLY this export/version and never alter the master profile.
                                          </div>
                                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                                            <input
                                              type="checkbox"
                                              checked={Boolean(draft.needs_review)}
                                              onChange={(e) =>
                                                updateDraftField(draft.employee_id, {
                                                  needs_review: e.target.checked,
                                                  ready_to_generate: !e.target.checked && Boolean(draft.resume_markdown.trim()),
                                                })
                                              }
                                            />
                                            <span>Flag as Needs Review (exclude from client ZIP)</span>
                                          </label>
                                        </div>

                                        {draft.missing_details.length > 0 && (
                                          <div className="banner banner-warn" style={{ marginBottom: 0, padding: '8px 12px', fontSize: 12 }}>
                                            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                                            <div>
                                              <strong>Missing Information (left out of exported resume):</strong>{' '}
                                              {draft.missing_details
                                                .map((m) => `${m.item} [${m.category}]`)
                                                .join(' · ')}
                                            </div>
                                          </div>
                                        )}

                                        {draft.traceability_notes && draft.traceability_notes.length > 0 && (
                                          <div className="banner banner-info" style={{ marginBottom: 0, padding: '8px 12px', fontSize: 11.5 }}>
                                            <div>
                                              <strong>Internal Traceability Check (never exported):</strong>{' '}
                                              {draft.traceability_notes.join(' | ')}
                                            </div>
                                          </div>
                                        )}

                                        <div className="grid-3" style={{ gap: 8 }}>
                                          <div className="field" style={{ margin: 0 }}>
                                            <label className="label" style={{ fontSize: 11 }}>Proposed Role / Assignment Label</label>
                                            <input
                                              className="input"
                                              value={draft.target_role_label}
                                              onChange={(e) =>
                                                updateDraftField(draft.employee_id, {
                                                  target_role_label: e.target.value,
                                                })
                                              }
                                            />
                                          </div>
                                          <div className="field" style={{ margin: 0 }}>
                                            <label className="label" style={{ fontSize: 11 }}>Submission Header / Headline</label>
                                            <input
                                              className="input"
                                              value={draft.headline}
                                              onChange={(e) =>
                                                updateDraftField(draft.employee_id, {
                                                  headline: e.target.value,
                                                  submission_header: e.target.value,
                                                })
                                              }
                                            />
                                          </div>
                                          <div className="field" style={{ margin: 0 }}>
                                            <label className="label" style={{ fontSize: 11 }}>Output Filename</label>
                                            <input
                                              className="input mono"
                                              value={draft.filename}
                                              onChange={(e) =>
                                                updateDraftField(draft.employee_id, {
                                                  filename: e.target.value,
                                                })
                                              }
                                            />
                                          </div>
                                        </div>

                                        <div className="field" style={{ margin: 0 }}>
                                          <label className="label">CV Body (Client-Facing English Markdown)</label>
                                          <textarea
                                            className="textarea mono"
                                            style={{ minHeight: 200, fontSize: 12 }}
                                            value={draft.resume_markdown}
                                            onChange={(e) =>
                                              updateDraftField(draft.employee_id, {
                                                resume_markdown: e.target.value,
                                                ready_to_generate: !draft.needs_review && Boolean(e.target.value.trim()),
                                              })
                                            }
                                          />
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
                );
              })()}

              {/* Step 3: Batch Results & Downloads Table */}
              {batchStep === 'results' && latestBatchRun && (
                <>
                  <div className={`banner ${latestBatchRun.failed_count > 0 ? 'banner-warn' : 'banner-ok'}`}>
                    {latestBatchRun.failed_count === 0 ? (
                      <CheckCircle2 size={16} />
                    ) : (
                      <AlertTriangle size={16} />
                    )}
                    <div>
                      <strong>
                        {latestBatchRun.mode === 'prompt' ? 'Prompt Mode ' : ''}Batch Completed:{' '}
                        {latestBatchRun.succeeded_count} Succeeded ·{' '}
                        {latestBatchRun.failed_count} Failed/Flagged
                      </strong>
                      <div style={{ fontSize: 12 }}>
                        Each succeeded DB resume has been saved as a finalized version and is available in
                        both the project list ZIP and the employee&apos;s &ldquo;My Project Resumes&rdquo; hub.
                      </div>
                    </div>
                  </div>

                  {latestBatchRun.needs_review_items && latestBatchRun.needs_review_items.length > 0 && (
                    <div className="banner banner-warn" style={{ flexDirection: 'column', gap: 6, alignItems: 'stretch' }}>
                      <strong>
                        Internal Needs Review ({latestBatchRun.needs_review_items.length}) — Excluded from Client Delivery
                      </strong>
                      <ul style={{ margin: 0, paddingLeft: 20, fontSize: 12 }}>
                        {latestBatchRun.needs_review_items.map((nr) => (
                          <li key={nr.employee_id}>
                            <strong className="mono">{nr.resource_id}</strong> ({nr.employee_name}): {nr.gap}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {latestBatchRun.succeeded_count > 0 && (
                      <a
                        className="btn btn-primary"
                        href={`/api/projects/${activeProject.id}/resumes/zip?batchId=${latestBatchRun.id}`}
                        download
                      >
                        <Archive size={15} /> Download Full Batch ZIP ({latestBatchRun.succeeded_count} PDFs)
                      </a>
                    )}
                    {latestBatchRun.failed_count > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={generatingBatch}
                        onClick={() => handleRetryFailed(latestBatchRun)}
                      >
                        <RefreshCw size={14} /> Retry Failed Only ({latestBatchRun.failed_count})
                      </button>
                    )}
                  </div>

                  <div className="card">
                    <div className="table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
                      <table className="data-table" style={{ fontSize: 12.5 }}>
                        <thead>
                          <tr>
                            <th>Employee</th>
                            <th>Status</th>
                            <th>Design Theme</th>
                            <th>Filename</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {latestBatchRun.items.map((item) => (
                            <tr
                              key={item.employee_id}
                              className={item.status === 'failed' ? 'row-failed' : undefined}
                            >
                              <td>
                                <strong>{item.employee_name}</strong>
                              </td>
                              <td>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
                                  <span className={`pill ${item.status === 'succeeded' ? 'pill-ok' : 'pill-danger'}`}>
                                    {item.status === 'succeeded' ? `Succeeded (v${item.version})` : 'Flagged / Failed'}
                                  </span>
                                  {item.error && (
                                    <span style={{ fontSize: 11.5, color: 'var(--danger)' }}>
                                      {item.error}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td>
                                {item.design_template ? (
                                  <span className="pill pill-muted">
                                    {RESUME_DESIGN_TEMPLATES.find((t) => t.id === item.design_template)
                                      ?.label || item.design_template}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                              <td className="mono" style={{ fontSize: 11.5 }}>
                                {item.filename || '—'}
                              </td>
                              <td>
                                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                  {item.status === 'succeeded' && item.resume_id ? (
                                    <>
                                      <a
                                        className="btn btn-secondary btn-sm"
                                        href={`/project-resumes/${item.resume_id}/preview`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        <Eye size={13} /> Preview Page
                                      </a>
                                      <a
                                        className="btn btn-secondary btn-sm"
                                        href={`/api/project-resumes/${item.resume_id}/pdf`}
                                        download={item.filename}
                                      >
                                        <Download size={13} /> Download PDF
                                      </a>
                                    </>
                                  ) : !item.employee_id.startsWith('adhoc-') ? (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => onOpenEmployee(item.employee_id)}
                                    >
                                      Fix Profile
                                    </button>
                                  ) : (
                                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                                      Pasted Record
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="modal-foot" style={{ justifyContent: 'space-between' }}>
              {batchStep === 'select' && (() => {
                const targetCount = batchMode === 'prompt' ? selectedEmpIds.length + parsedAdhocCount : selectedEmpIds.length;
                const canRun = batchMode === 'prompt' ? targetCount > 0 && Boolean(promptText.trim()) : targetCount > 0;
                return (
                <>
                  <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                    {targetCount} resource(s) ready for {batchMode === 'prompt' ? (promptAssignmentLabel.trim() || activeProject.name) : activeProject.name}
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setBatchModalOpen(false)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={buildingPreview || !canRun}
                      onClick={() => runPreview()}
                    >
                      {buildingPreview ? (
                        <>
                          <RefreshCw size={14} className="spin" />{' '}
                          {batchMode === 'prompt' ? 'Generating Drafts…' : 'Building Previews...'}
                        </>
                      ) : (
                        <>
                          {batchMode === 'prompt'
                            ? `Generate Prompt Drafts (${targetCount}) →`
                            : `Preview Selected (${targetCount}) →`}
                        </>
                      )}
                    </button>
                  </div>
                </>
                );
              })()}

              {batchStep === 'preview' && (() => {
                const eligibleDbCount = previews.filter(
                  (d) => !d.needs_review && !d.is_adhoc && d.ready_to_generate && Boolean(d.resume_markdown.trim())
                ).length;
                const eligibleTotalCount = previews.filter(
                  (d) => !d.needs_review && d.ready_to_generate && Boolean(d.resume_markdown.trim())
                ).length;
                const hasDbTargets = previews.some((d) => !d.is_adhoc);

                return (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setBatchStep('select')}
                  >
                    ← Back to Selection
                  </button>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {(batchMode === 'prompt' || previews.some((d) => Boolean(d.prompt_mode))) && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={downloadingDraftZip || eligibleTotalCount === 0}
                        onClick={handleDownloadInstantZip}
                      >
                        <Archive size={13} />{' '}
                        {downloadingDraftZip
                          ? 'Zipping…'
                          : `Download Eligible ZIP (${eligibleTotalCount})`}
                      </button>
                    )}
                    {(randomizeDesign || randomizeExperience) && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={buildingPreview}
                        onClick={() => {
                          const nextSeed = previewSeed + 17;
                          setPreviewSeed(nextSeed);
                          runPreview(nextSeed);
                        }}
                      >
                        <Shuffle size={13} /> Re-roll Randomization
                      </button>
                    )}
                    {hasDbTargets && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={generatingBatch}
                        onClick={handleGenerateBatch}
                      >
                        {generatingBatch ? (
                          <>
                            <RefreshCw size={14} className="spin" /> Generating PDFs...
                          </>
                        ) : (
                          <>
                            <FileText size={14} /> Finalize &amp; Save{' '}
                            {eligibleDbCount > 0 ? `${eligibleDbCount} DB PDF(s)` : 'Batch Log'}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </>
                );
              })()}

              {batchStep === 'results' && latestBatchRun && (
                <>
                  <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                    {latestBatchRun.succeeded_count}/{latestBatchRun.total_count} succeeded
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setBatchModalOpen(false)}
                  >
                    Done
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
