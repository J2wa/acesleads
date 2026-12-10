'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Briefcase,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GraduationCap,
  History,
  Languages,
  Mail,
  Plus,
  Printer,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import { formatShortDate } from '@/lib/constants';
import {
  EMPLOYEE_AVAILABILITY_MAP,
  EMPLOYEE_AVAILABILITY_OPTIONS,
  EMPLOYEE_DOMAIN_PRESETS,
  parseSkillsList,
} from '@/lib/employee-csv';
import {
  looksLikeRawEmailHandle,
  parseEmailProfileInput,
} from '@/lib/email-profile';
import {
  ACES_PROJECT_CATEGORY_PRESETS,
  ACES_PROJECT_PRESET_MAP,
  COMPANY_EXPERIENCE_TEMPLATES,
  evaluateResumeFreshness,
  LANGUAGE_PROFICIENCY_OPTIONS,
} from '@/lib/project-resume-engine';
import type { ExtractedResumeProfileFields } from '@/lib/gemini-resume';
import { downloadResumePdf, openPdfPreviewTab, openPrintableResume } from '@/lib/resume-pdf';
import type {
  AcesProjectCategory,
  Company,
  EmployeeAvailability,
  EmployeeCertification,
  EmployeeDrawerTab,
  EmployeeEducation,
  EmployeeLanguage,
  EmployeeRecord,
  EmployeeWorkExperience,
  LanguageProficiencyLevel,
  PartnerRecord,
  ProjectResumeRecord,
  ResumeContactVisibility,
  ResumeProject,
  ResumeTailoringMode,
  TailoredResumeResult,
  TailoredResumeVersion,
} from '@/lib/types';

interface EmployeeDrawerProps {
  employee: EmployeeRecord | null;
  initialTab?: EmployeeDrawerTab;
  onClose: () => void;
  companies: Company[];
  partners: PartnerRecord[];
  projects?: ResumeProject[];
  projectResumes?: ProjectResumeRecord[];
  hasGeminiKey: boolean;
  onUpdateEmployee: (id: string, patch: Record<string, unknown>) => Promise<EmployeeRecord | void>;
  onDeleteEmployee: (id: string) => Promise<void>;
  onRefreshWorkspace?: () => Promise<void>;
  onToast?: (msg: string, isError?: boolean) => void;
}

const TAILOR_MODE_OPTIONS: Array<{
  id: ResumeTailoringMode;
  label: string;
  hint: string;
}> = [
  {
    id: 'focused',
    label: 'Focused Best-Hire',
    hint: '1–2 page client-ready resume omitting off-domain roles',
  },
  {
    id: 'strict_ats',
    label: 'Strict ATS Match',
    hint: 'Tight JD keyword alignment & aggressive pruning',
  },
  {
    id: 'executive_bio',
    label: 'Executive Pod Bio',
    hint: 'Compact 1-page specialist profile for ACES SOWs',
  },
];

const QUICK_PROMPT_PRESETS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Omit unrelated roles & highlight credentials',
    prompt:
      'Omit all unrelated hospitality, retail, campus, or off-domain jobs. Lead with domain credentials, licenses, and evaluation/QA outcomes that directly match this project.',
  },
  {
    label: 'Tight 1-page client pod pitch',
    prompt:
      'Condense into a crisp 1-page specialist bio ready to attach to a client proposal. Emphasize <24h overnight turnaround reliability, inter-annotator agreement (>98% IAA), and direct project impact.',
  },
  {
    label: 'Emphasize AI evaluation & QA accuracy',
    prompt:
      'Re-frame bullets around AI model evaluation, disagreement adjudication, error taxonomy creation, and pre-release safety/regression benchmarks. Drop redundant operational duties.',
  },
];

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function countWords(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export default function EmployeeDrawer({
  employee,
  initialTab,
  onClose,
  companies,
  partners,
  projects = [],
  projectResumes = [],
  hasGeminiKey,
  onUpdateEmployee,
  onDeleteEmployee,
  onRefreshWorkspace,
  onToast,
}: EmployeeDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<EmployeeDrawerTab>(initialTab || 'profile');

  // Profile & Master Resume editable state (reset via key in parent)
  const [fullName, setFullName] = useState(employee?.full_name || '');
  const [preferredResumeName, setPreferredResumeName] = useState(
    employee?.preferred_resume_name || employee?.full_name || ''
  );
  const [email, setEmail] = useState(employee?.email || '');
  const [domain, setDomain] = useState(employee?.domain || '');
  const [roleTitle, setRoleTitle] = useState(employee?.role_title || '');
  const [availability, setAvailability] = useState<EmployeeAvailability>(
    employee?.availability || 'available'
  );
  const [experienceYears, setExperienceYears] = useState(
    employee?.experience_years != null ? String(employee.experience_years) : ''
  );
  const [location, setLocation] = useState(employee?.location || '');
  const [hourlyRate, setHourlyRate] = useState(employee?.hourly_rate || '');
  const [phone, setPhone] = useState(employee?.phone || '');
  const [credentials, setCredentials] = useState(employee?.credentials || '');
  const [skillsText, setSkillsText] = useState((employee?.skills || []).join(', '));
  const [toolsText, setToolsText] = useState((employee?.tools || []).join(', '));
  const [linkedinUrl, setLinkedinUrl] = useState(employee?.linkedin_url || '');
  const [portfolioUrl, setPortfolioUrl] = useState(employee?.portfolio_url || '');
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
  const [resumeUrl, setResumeUrl] = useState(employee?.resume_url || '');
  const [resumeFilename, setResumeFilename] = useState(employee?.resume_filename || '');
  const [resumeText, setResumeText] = useState(employee?.resume_text || '');
  const [notes, setNotes] = useState(employee?.notes || '');
  const [autoFillFromUpload, setAutoFillFromUpload] = useState(true);
  const [extractingFile, setExtractingFile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [resolvingEmail, setResolvingEmail] = useState(false);
  const [profileErr, setProfileErr] = useState('');

  // Company-Based Related Experience Form State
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

  // AI Resume Tailor state
  const [crmContextKey, setCrmContextKey] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [tailoringMode, setTailoringMode] = useState<ResumeTailoringMode>('focused');
  const [jobDescription, setJobDescription] = useState('');
  const [customPrompt, setCustomPrompt] = useState(QUICK_PROMPT_PRESETS[0].prompt);
  const [tailoring, setTailoring] = useState(false);
  const [tailorErr, setTailorErr] = useState('');
  const [tailorResult, setTailorResult] = useState<TailoredResumeResult | null>(
    employee?.tailored_resumes?.[0]?.result || null
  );
  const [editedMarkdown, setEditedMarkdown] = useState(
    employee?.tailored_resumes?.[0]?.result?.tailored_resume_markdown || ''
  );
  const [resultSubTab, setResultSubTab] = useState<'resume' | 'audit' | 'compare'>('resume');
  const [savingVersion, setSavingVersion] = useState(false);
  const [versionSaved, setVersionSaved] = useState(Boolean(employee?.tailored_resumes?.[0]));

  const parsedSkills = useMemo(() => parseSkillsList(skillsText), [skillsText]);
  const parsedTools = useMemo(() => parseSkillsList(toolsText), [toolsText]);

  if (!employee) return null;

  const availMeta = EMPLOYEE_AVAILABILITY_MAP[availability] || EMPLOYEE_AVAILABILITY_MAP.available;
  const masterWords = countWords(resumeText);
  const versions = employee.tailored_resumes || [];

  const selectedCompanyId = crmContextKey.startsWith('company:')
    ? crmContextKey.slice('company:'.length)
    : null;

  function applyCrmContext(key: string) {
    setCrmContextKey(key);
    if (!key) return;
    if (key.startsWith('company:')) {
      const cid = key.slice('company:'.length);
      const comp = companies.find((c) => c.id === cid);
      if (!comp) return;
      if (!projectTitle.trim()) {
        setProjectTitle(`${comp.name} — ${comp.industry || 'Specialist Pod'}`);
      }
      const block = [
        `Target Client: ${comp.name}${comp.industry ? ` (${comp.industry})` : ''}`,
        comp.buying_signal ? `Technical Need / Buying Signal: ${comp.buying_signal}` : '',
        comp.proposed_pitch ? `Project Scope / Offer: ${comp.proposed_pitch}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      setJobDescription((prev) => (prev.trim() ? `${prev.trim()}\n\n${block}` : block));
      onToast?.(`Loaded context from ${comp.name}.`);
    } else if (key.startsWith('partner:')) {
      const pid = key.slice('partner:'.length);
      const partner = partners.find((p) => p.id === pid);
      if (!partner) return;
      const firstJob = partner.jobs[0];
      if (!projectTitle.trim()) {
        setProjectTitle(
          `${partner.partner_name}${firstJob?.title ? ` — ${firstJob.title}` : ' Pod'}`
        );
      }
      const block = [
        `Partner Account: ${partner.partner_name}`,
        firstJob ? `Active Job: ${firstJob.title} (${firstJob.service_line})` : '',
        firstJob?.scope_notes ? `Scope Notes: ${firstJob.scope_notes}` : '',
        partner.notes ? `Partner Notes: ${partner.notes}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      setJobDescription((prev) => (prev.trim() ? `${prev.trim()}\n\n${block}` : block));
      onToast?.(`Loaded context from partner ${partner.partner_name}.`);
    }
  }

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
      onToast?.('Company name and role title are required.', true);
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
    onToast?.('Added experience to profile draft. Click "Save Profile & Resume" to persist.');
  }

  function handleEmailFieldChange(val: string) {
    const parsed = parseEmailProfileInput(val);
    if (val.includes('<') && parsed.email) {
      setEmail(parsed.email);
      if (
        parsed.explicitDisplayName &&
        (!fullName.trim() || looksLikeRawEmailHandle(fullName, parsed.email))
      ) {
        const prevFull = fullName.trim();
        setFullName(parsed.explicitDisplayName);
        if (
          !preferredResumeName.trim() ||
          preferredResumeName.trim() === prevFull ||
          looksLikeRawEmailHandle(preferredResumeName, parsed.email)
        ) {
          setPreferredResumeName(parsed.explicitDisplayName);
        }
      } else if (!fullName.trim() && parsed.derivedName) {
        setFullName(parsed.derivedName);
      }
      return;
    }
    setEmail(val);
    if (parsed.email && (!fullName.trim() || looksLikeRawEmailHandle(fullName, parsed.email))) {
      const prevFull = fullName.trim();
      setFullName(parsed.derivedName);
      if (
        !preferredResumeName.trim() ||
        preferredResumeName.trim() === prevFull ||
        looksLikeRawEmailHandle(preferredResumeName, parsed.email)
      ) {
        setPreferredResumeName(parsed.derivedName);
      }
    }
  }

  async function handleResolveFromEmail(saveImmediately = false) {
    if (!employee) return;
    const rawInput = email.trim() || fullName.trim();
    if (!rawInput || !rawInput.includes('@')) {
      setProfileErr('Enter an email address first to pull profile info from it.');
      return;
    }
    setProfileErr('');
    setResolvingEmail(true);
    try {
      const res = await fetch('/api/employees/resolve-email-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: employee.id,
          email: email.trim() || rawInput,
          apply: saveImmediately,
          use_ai: true,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        resolved?: {
          email: string;
          full_name: string;
          location?: string;
          role_title?: string;
          linkedin_url?: string;
          portfolio_url?: string;
          phone?: string;
          source: string;
          source_label: string;
        };
        employee?: EmployeeRecord;
        error?: string;
      };
      if (!res.ok || !json.resolved) {
        setProfileErr(json.error || `Could not resolve profile from email (HTTP ${res.status}).`);
        return;
      }
      const r = json.resolved;
      const shouldUpdateName =
        Boolean(r.full_name) &&
        (!fullName.trim() ||
          looksLikeRawEmailHandle(fullName, r.email) ||
          r.source !== 'email_handle');

      if (r.email) setEmail(r.email);
      if (shouldUpdateName) {
        const prevFull = fullName.trim();
        setFullName(r.full_name);
        if (
          !preferredResumeName.trim() ||
          preferredResumeName.trim() === prevFull ||
          looksLikeRawEmailHandle(preferredResumeName, r.email)
        ) {
          setPreferredResumeName(r.full_name);
        }
      }
      if (!location.trim() && r.location) setLocation(r.location);
      if (!roleTitle.trim() && r.role_title) setRoleTitle(r.role_title);
      if (!linkedinUrl.trim() && r.linkedin_url) setLinkedinUrl(r.linkedin_url);
      if (!portfolioUrl.trim() && r.portfolio_url) setPortfolioUrl(r.portfolio_url);
      if (!phone.trim() && r.phone) setPhone(r.phone);

      if (saveImmediately) {
        await onRefreshWorkspace?.();
        onToast?.(`Saved "${r.full_name}" from email (${r.source_label}).`);
      } else {
        onToast?.(`Pulled "${r.full_name}" (${r.source_label}). Click Save Profile Changes to keep.`);
      }
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Email profile lookup failed.');
    } finally {
      setResolvingEmail(false);
    }
  }

  async function handleSaveProfile(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!employee) return;
    setProfileErr('');
    const parsedEmail = email.trim() ? parseEmailProfileInput(email) : null;
    const effectiveEmail = parsedEmail?.email || email.trim();
    const effectiveName =
      fullName.trim() ||
      parsedEmail?.explicitDisplayName ||
      parsedEmail?.derivedName ||
      '';
    if (!effectiveName) {
      setProfileErr('Enter either a Full Name or an Email address.');
      return;
    }
    if (effectiveName !== fullName.trim()) setFullName(effectiveName);
    if (effectiveEmail !== email.trim()) setEmail(effectiveEmail);
    const effectivePreferredName = preferredResumeName.trim() || effectiveName;
    if (!preferredResumeName.trim()) setPreferredResumeName(effectivePreferredName);

    setSavingProfile(true);
    try {
      await onUpdateEmployee(employee.id, {
        full_name: effectiveName,
        preferred_resume_name: effectivePreferredName,
        email: effectiveEmail,
        domain: domain.trim(),
        role_title: roleTitle.trim(),
        availability,
        experience_years: experienceYears.trim() ? Number(experienceYears) : null,
        location: location.trim(),
        hourly_rate: hourlyRate.trim(),
        phone: phone.trim(),
        credentials: credentials.trim(),
        skills: parsedSkills,
        tools: parsedTools,
        linkedin_url: linkedinUrl.trim(),
        portfolio_url: portfolioUrl.trim(),
        contact_visibility: contactVis,
        work_experiences: workExperiences,
        education: educationList.filter((ed) => ed.institution.trim() || ed.degree.trim()),
        languages: languagesList.filter((l) => l.language.trim()),
        certifications: certList.filter((c) => c.name.trim()),
        resume_url: resumeUrl.trim(),
        resume_filename: resumeFilename.trim(),
        resume_text: resumeText,
        notes,
      });
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Could not save employee.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleResumeFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileErr('');
    setExtractingFile(true);

    try {
      const lower = file.name.toLowerCase();
      const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
      const isText =
        file.type === 'text/plain' ||
        file.type === 'text/markdown' ||
        lower.endsWith('.txt') ||
        lower.endsWith('.md');

      if (!isPdf && !isText) {
        setProfileErr('Upload a .pdf, .txt, or .md resume file.');
        return;
      }
      if (file.size > 7 * 1024 * 1024) {
        setProfileErr('Resume file exceeds 7 MB limit.');
        return;
      }

      const payload: Record<string, unknown> = {
        filename: file.name,
        mime_type: isPdf ? 'application/pdf' : lower.endsWith('.md') ? 'text/markdown' : 'text/plain',
      };

      if (isPdf) {
        payload.data_base64 = await readFileAsBase64(file);
      } else {
        payload.text_content = await file.text();
      }

      const res = await fetch('/api/ai/extract-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        resume_text?: string;
        extracted_fields?: ExtractedResumeProfileFields;
        error?: string;
      };
      if (!res.ok || !json.resume_text) {
        setProfileErr(json.error || `Failed to extract resume (HTTP ${res.status}).`);
        return;
      }

      setResumeText(json.resume_text);
      setResumeFilename(file.name);

      if (autoFillFromUpload && json.extracted_fields) {
        const ef = json.extracted_fields;
        if (!email.trim() && ef.email) setEmail(ef.email);
        if (!domain.trim() && ef.domain) setDomain(ef.domain);
        if (!roleTitle.trim() && ef.role_title) setRoleTitle(ef.role_title);
        if (!credentials.trim() && ef.credentials) setCredentials(ef.credentials);
        if (!location.trim() && ef.location) setLocation(ef.location);
        if (!experienceYears.trim() && ef.experience_years != null) {
          setExperienceYears(String(ef.experience_years));
        }
        if (!linkedinUrl.trim() && ef.linkedin_url) setLinkedinUrl(ef.linkedin_url);
        if (!portfolioUrl.trim() && ef.portfolio_url) setPortfolioUrl(ef.portfolio_url);
        if (!phone.trim() && ef.phone) setPhone(ef.phone);
        if (!skillsText.trim() && ef.skills && ef.skills.length > 0) {
          setSkillsText(ef.skills.join(', '));
        }
      }

      onToast?.(
        `Extracted ${countWords(json.resume_text)} words from ${file.name}. Click Save Profile & Resume to persist.`
      );
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Could not read resume file.');
    } finally {
      setExtractingFile(false);
      e.target.value = '';
    }
  }

  async function handleRunTailor() {
    if (!employee) return;
    setTailorErr('');
    if (!resumeText.trim()) {
      setTailorErr('Master resume is empty. Paste or upload a resume in Profile & Master Resume first.');
      return;
    }
    if (!jobDescription.trim() && !customPrompt.trim()) {
      setTailorErr('Provide a Job Description / Project Brief or a Custom Tailoring Prompt.');
      return;
    }

    setTailoring(true);
    try {
      const res = await fetch('/api/ai/tailor-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: employee.id,
          resume_text_override: resumeText,
          job_description: jobDescription,
          custom_prompt: customPrompt,
          project_title: projectTitle.trim() || undefined,
          company_id: selectedCompanyId,
          tailoring_mode: tailoringMode,
          save_version: false,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        result?: TailoredResumeResult;
        error?: string;
      };
      if (!res.ok || !json.result) {
        setTailorErr(json.error || `Resume tailoring failed (HTTP ${res.status}).`);
        return;
      }

      setTailorResult(json.result);
      setEditedMarkdown(json.result.tailored_resume_markdown);
      setVersionSaved(false);
      setResultSubTab('resume');
      onToast?.(
        `Tailored resume ready (${json.result.match_score}% match · ${json.result.omitted_experiences.length} experience(s) omitted).`
      );
    } catch {
      setTailorErr('Network error while tailoring resume with Gemini.');
    } finally {
      setTailoring(false);
    }
  }

  async function handleSaveVersion() {
    if (!employee || !tailorResult) return;
    setSavingVersion(true);
    try {
      const comp = selectedCompanyId
        ? companies.find((c) => c.id === selectedCompanyId)
        : undefined;
      const effectiveResult: TailoredResumeResult = {
        ...tailorResult,
        tailored_resume_markdown: editedMarkdown.trim() || tailorResult.tailored_resume_markdown,
      };
      await onUpdateEmployee(employee.id, {
        add_tailored_version: {
          project_title:
            projectTitle.trim() ||
            (comp ? `${comp.name} Tailored Resume` : 'Tailored Project Resume'),
          company_id: selectedCompanyId,
          company_name: comp?.name || '',
          job_description: jobDescription,
          custom_prompt: customPrompt,
          tailoring_mode: tailoringMode,
          result: effectiveResult,
        },
      });
      setTailorResult(effectiveResult);
      setVersionSaved(true);
    } finally {
      setSavingVersion(false);
    }
  }

  async function handleApplyTailoredToMaster() {
    if (!employee || !editedMarkdown.trim()) return;
    if (
      !window.confirm(
        `Replace ${employee.full_name}'s Master Resume text with this tailored version? (Previous text is overwritten once saved.)`
      )
    ) {
      return;
    }
    setResumeText(editedMarkdown);
    await onUpdateEmployee(employee.id, { resume_text: editedMarkdown });
    onToast?.(`Updated ${employee.full_name}'s Master Resume.`);
  }

  function loadSavedVersionIntoTailor(ver: TailoredResumeVersion) {
    setProjectTitle(ver.project_title);
    setJobDescription(ver.job_description);
    setCustomPrompt(ver.custom_prompt);
    setTailoringMode(ver.tailoring_mode);
    setCrmContextKey(ver.company_id ? `company:${ver.company_id}` : '');
    setTailorResult(ver.result);
    setEditedMarkdown(ver.result.tailored_resume_markdown);
    setVersionSaved(true);
    setResultSubTab('resume');
    setActiveTab('tailor');
  }

  async function handleDeleteVersion(versionId: string) {
    if (!employee) return;
    if (!window.confirm('Delete this saved tailored resume version?')) return;
    await onUpdateEmployee(employee.id, { delete_tailored_version_id: versionId });
  }

  function exportPdf(markdown: string, headline?: string, projLabel?: string) {
    const fname = downloadResumePdf({
      fullName: fullName || employee?.full_name || 'Employee',
      headline: headline || roleTitle || domain,
      email,
      phone,
      location,
      domain,
      linkedinUrl,
      portfolioUrl,
      projectLabel: projLabel,
      resumeMarkdown: markdown,
    });
    onToast?.(`Downloaded ${fname}`);
  }

  function printResume(markdown: string, headline?: string, projLabel?: string) {
    openPrintableResume({
      fullName: fullName || employee?.full_name || 'Employee',
      headline: headline || roleTitle || domain,
      email,
      phone,
      location,
      domain,
      linkedinUrl,
      portfolioUrl,
      projectLabel: projLabel,
      resumeMarkdown: markdown,
    });
  }

  function previewPdf(markdown: string, headline?: string, projLabel?: string) {
    openPdfPreviewTab({
      fullName: fullName || employee?.full_name || 'Employee',
      headline: headline || roleTitle || domain,
      email,
      phone,
      location,
      domain,
      linkedinUrl,
      portfolioUrl,
      projectLabel: projLabel,
      resumeMarkdown: markdown,
    });
  }

  return (
    <div
      className="overlay overlay-drawer"
      onClick={() => {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
          return;
        }
        onClose();
      }}
    >
      <aside className="drawer drawer-wide" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="kicker">EMPLOYEE RECORD</span>
              <span className={`pill ${availMeta.pillClass}`}>{availMeta.label}</span>
              {domain && <span className="pill pill-blue">{domain}</span>}
              {experienceYears && (
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {experienceYears} yrs exp
                </span>
              )}
            </div>
            <h2 style={{ margin: '6px 0 4px', fontSize: 22, color: 'var(--ink)' }}>
              {fullName || employee.full_name}
            </h2>
            <div
              style={{
                display: 'flex',
                gap: 10,
                flexWrap: 'wrap',
                alignItems: 'center',
                fontSize: 13,
                color: 'var(--muted)',
              }}
            >
              {roleTitle && <strong style={{ color: 'var(--ink-2)' }}>{roleTitle}</strong>}
              {email && (
                <a
                  href={`mailto:${email}`}
                  style={{
                    color: 'var(--blue)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <Mail size={12} /> {email}
                </a>
              )}
              {linkedinUrl && (
                <a
                  href={linkedinUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11.5 }}
                >
                  LinkedIn <ExternalLink size={11} />
                </a>
              )}
              {portfolioUrl && (
                <a
                  href={portfolioUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11.5 }}
                >
                  Portfolio <ExternalLink size={11} />
                </a>
              )}
              {resumeUrl && (
                <a
                  href={resumeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="pill"
                  style={{ color: 'var(--blue)', fontSize: 11.5 }}
                >
                  External CV <ExternalLink size={11} />
                </a>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setActiveTab('tailor')}
            >
              <Sparkles size={13} /> AI Resume Tailor
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="drawer-body">
          {/* Drawer Mode Tabs */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div className="tabs" role="tablist" aria-label="Employee drawer sections">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'profile'}
                className={`tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
                onClick={() => setActiveTab('profile')}
              >
                <Briefcase size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                Profile &amp; Master Resume
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'tailor'}
                className={`tab-btn ${activeTab === 'tailor' ? 'active' : ''}`}
                onClick={() => setActiveTab('tailor')}
              >
                <Sparkles size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                AI Resume Tailor
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'versions'}
                className={`tab-btn ${activeTab === 'versions' ? 'active' : ''}`}
                onClick={() => setActiveTab('versions')}
              >
                <History size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                Saved Versions ({versions.length})
              </button>
            </div>

            <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              Updated {formatShortDate(employee.updated_at)}
            </span>
          </div>

          {/* ==================== TAB 1: PROFILE & MASTER RESUME ==================== */}
          {activeTab === 'profile' && (
            <form
              id="employee-profile-form"
              onSubmit={handleSaveProfile}
              style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            >
              {profileErr && (
                <div className="banner banner-danger">
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{profileErr}</span>
                </div>
              )}

              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <span className="kicker">CORE PROFILE &amp; DOMAIN</span>
                    <h3 className="card-title" style={{ marginTop: 2 }}>
                      Employee Details &amp; Availability
                    </h3>
                  </div>
                </div>

                {email.trim() && (!fullName.trim() || looksLikeRawEmailHandle(fullName, email)) && (
                  <div className="banner banner-info" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 260px' }}>
                      <Mail size={15} style={{ flexShrink: 0 }} />
                      <span style={{ fontSize: 12.5 }}>
                        {fullName.trim()
                          ? 'This profile name looks like a raw email handle. Pull a clean profile name and workspace/Gravatar info from the email?'
                          : 'Email-only input detected — derive the profile name and available details from this email.'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={resolvingEmail}
                        onClick={() => handleResolveFromEmail(false)}
                      >
                        <Sparkles size={13} />{' '}
                        {resolvingEmail ? 'Resolving…' : 'Pull Name from Email'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={resolvingEmail || savingProfile}
                        onClick={() => handleResolveFromEmail(true)}
                      >
                        {resolvingEmail ? 'Saving…' : 'Pull & Save'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="form-grid">
                  <div className="field">
                    <label>Full Name (auto-derived from Email if blank)</label>
                    <input
                      className="input"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Dr. Clarisse Mendoza, MD"
                    />
                  </div>
                  <div className="field">
                    <label>Preferred Resume Name</label>
                    <input
                      className="input"
                      value={preferredResumeName}
                      onChange={(e) => setPreferredResumeName(e.target.value)}
                      placeholder="e.g. Clarisse Mendoza, MD"
                    />
                  </div>
                  <div className="field">
                    <label>Email</label>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        className="input"
                        type="text"
                        value={email}
                        onChange={(e) => handleEmailFieldChange(e.target.value)}
                        placeholder="specialist@acesintelligence.xyz or Name <email>"
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={resolvingEmail || (!email.trim() && !fullName.trim().includes('@'))}
                        onClick={() => handleResolveFromEmail(false)}
                        title="Derive profile name & lookup workspace/Gravatar info from this email"
                      >
                        <Sparkles size={13} />{' '}
                        {resolvingEmail ? 'Pulling…' : 'From Email'}
                      </button>
                    </div>
                  </div>
                  <div className="field">
                    <label>Domain / Specialization</label>
                    <input
                      className="input"
                      list="employee-domain-presets"
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      placeholder="e.g. Clinical & Healthcare AI"
                    />
                    <datalist id="employee-domain-presets">
                      {EMPLOYEE_DOMAIN_PRESETS.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </div>
                  <div className="field col-span-2">
                    <label>Role / Title</label>
                    <input
                      className="input"
                      value={roleTitle}
                      onChange={(e) => setRoleTitle(e.target.value)}
                      placeholder="e.g. Senior Clinical AI Safety Reviewer"
                    />
                  </div>
                </div>

                <div className="form-grid-3">
                  <div className="field">
                    <label>Availability</label>
                    <select
                      className="select"
                      value={availability}
                      onChange={(e) => setAvailability(e.target.value as EmployeeAvailability)}
                    >
                      {EMPLOYEE_AVAILABILITY_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Years of Experience</label>
                    <input
                      className="input"
                      type="number"
                      min="0"
                      max="60"
                      step="0.5"
                      value={experienceYears}
                      onChange={(e) => setExperienceYears(e.target.value)}
                      placeholder="e.g. 6"
                    />
                  </div>
                  <div className="field">
                    <label>Hourly / Pod Rate</label>
                    <input
                      className="input"
                      value={hourlyRate}
                      onChange={(e) => setHourlyRate(e.target.value)}
                      placeholder="e.g. $42/hr"
                    />
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label>Location / Timezone</label>
                    <input
                      className="input"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      placeholder="e.g. Manila, PH (US/EU Overnight SLA)"
                    />
                  </div>
                  <div className="field">
                    <label>Phone / WhatsApp</label>
                    <input
                      className="input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+63 917 555 0142"
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Credentials / Licenses / Education</label>
                    <input
                      className="input"
                      value={credentials}
                      onChange={(e) => setCredentials(e.target.value)}
                      placeholder="e.g. PRC-Licensed Physician (MD), Internal Medicine Residency"
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Skills &amp; Competencies (comma-separated)</label>
                    <input
                      className="input"
                      value={skillsText}
                      onChange={(e) => setSkillsText(e.target.value)}
                      placeholder="SOAP Note QA, Medical VLM Reasoning, Disagreement Adjudication"
                    />
                    {parsedSkills.length > 0 && (
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 4 }}>
                        {parsedSkills.map((sk) => (
                          <span key={sk} className="pill" style={{ fontSize: 11 }}>
                            {sk}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="field col-span-2">
                    <label>Verified Tools &amp; Software (comma-separated)</label>
                    <input
                      className="input"
                      value={toolsText}
                      onChange={(e) => setToolsText(e.target.value)}
                      placeholder="Praat, Audacity, Aegisub, Python, CVAT, Label Studio"
                    />
                  </div>
                  <div className="field">
                    <label>LinkedIn URL</label>
                    <input
                      className="input"
                      value={linkedinUrl}
                      onChange={(e) => setLinkedinUrl(e.target.value)}
                      placeholder="https://linkedin.com/in/..."
                    />
                  </div>
                  <div className="field">
                    <label>Portfolio / GitHub URL</label>
                    <input
                      className="input"
                      value={portfolioUrl}
                      onChange={(e) => setPortfolioUrl(e.target.value)}
                      placeholder="https://github.com/..."
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>External Resume URL (Google Drive / PDF link)</label>
                    <input
                      className="input"
                      value={resumeUrl}
                      onChange={(e) => setResumeUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                    />
                  </div>
                </div>

                {/* Export Contact Visibility */}
                <div style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--line)' }}>
                  <span className="kicker">EXPORT CONTACT VISIBILITY (APPEARS ON PROJECT PDFs)</span>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 6, fontSize: 12.5 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <input
                        type="checkbox"
                        checked={contactVis.show_email}
                        onChange={(e) => setContactVis((p) => ({ ...p, show_email: e.target.checked }))}
                      />
                      Show Email
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <input
                        type="checkbox"
                        checked={contactVis.show_phone}
                        onChange={(e) => setContactVis((p) => ({ ...p, show_phone: e.target.checked }))}
                      />
                      Show Phone
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <input
                        type="checkbox"
                        checked={contactVis.show_location}
                        onChange={(e) => setContactVis((p) => ({ ...p, show_location: e.target.checked }))}
                      />
                      Show Location
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <input
                        type="checkbox"
                        checked={contactVis.show_linkedin}
                        onChange={(e) => setContactVis((p) => ({ ...p, show_linkedin: e.target.checked }))}
                      />
                      Show LinkedIn
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <input
                        type="checkbox"
                        checked={contactVis.show_portfolio}
                        onChange={(e) => setContactVis((p) => ({ ...p, show_portfolio: e.target.checked }))}
                      />
                      Show Portfolio
                    </label>
                  </div>
                </div>
              </section>

              {/* Languages, Education & Certifications */}
              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <span className="kicker">LANGUAGES, EDUCATION &amp; CERTIFICATIONS</span>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <Languages size={13} /> Languages &amp; Proficiency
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
                    <div key={idx} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6 }}>
                      <input
                        className="input"
                        placeholder="Language"
                        value={lang.language}
                        onChange={(e) =>
                          setLanguagesList((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, language: e.target.value } : l))
                          )
                        }
                      />
                      <select
                        className="select"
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
                      <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, whiteSpace: 'nowrap' }}>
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
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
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
                  {educationList.map((ed, idx) => (
                    <div key={ed.id || idx} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1.2fr 74px 74px auto', gap: 6, marginTop: 6 }}>
                      <input
                        className="input"
                        placeholder="Institution"
                        value={ed.institution}
                        onChange={(e) =>
                          setEducationList((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, institution: e.target.value } : x))
                          )
                        }
                      />
                      <input
                        className="input"
                        placeholder="Degree"
                        value={ed.degree}
                        onChange={(e) =>
                          setEducationList((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, degree: e.target.value } : x))
                          )
                        }
                      />
                      <input
                        className="input"
                        placeholder="Start"
                        value={ed.start_year}
                        onChange={(e) =>
                          setEducationList((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, start_year: e.target.value } : x))
                          )
                        }
                      />
                      <input
                        className="input"
                        placeholder="End"
                        value={ed.end_year}
                        onChange={(e) =>
                          setEducationList((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, end_year: e.target.value } : x))
                          )
                        }
                      />
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setEducationList((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label style={{ fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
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
                      <Plus size={12} /> Add Cert
                    </button>
                  </div>
                  {certList.map((cert, idx) => (
                    <div key={cert.id || idx} style={{ display: 'grid', gridTemplateColumns: '1.5fr 1.2fr 74px auto', gap: 6, marginTop: 6 }}>
                      <input
                        className="input"
                        placeholder="Certification Name"
                        value={cert.name}
                        onChange={(e) =>
                          setCertList((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                          )
                        }
                      />
                      <input
                        className="input"
                        placeholder="Issuer"
                        value={cert.issuer}
                        onChange={(e) =>
                          setCertList((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, issuer: e.target.value } : x))
                          )
                        }
                      />
                      <input
                        className="input"
                        placeholder="Year"
                        value={cert.year}
                        onChange={(e) =>
                          setCertList((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, year: e.target.value } : x))
                          )
                        }
                      />
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setCertList((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              {/* Company-Based Related Experience & Confirmed Work History */}
              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span className="kicker">COMPANY-BASED &amp; WORK EXPERIENCE ({workExperiences.length})</span>
                    <h3 className="card-title" style={{ marginTop: 2 }}>
                      Confirmed Experience for Batch Tailoring
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowAddExp((v) => !v)}
                  >
                    <Plus size={13} /> Add Company-Based Related Experience
                  </button>
                </div>

                {showAddExp && (
                  <div className="ai-form-card" style={{ padding: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <strong style={{ fontSize: 12.5 }}>New Confirmed Company Experience</strong>
                      <select
                        className="select"
                        style={{ width: 'auto', fontSize: 11.5 }}
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) applyCompanyExpTemplate(e.target.value);
                        }}
                      >
                        <option value="">Template helper (optional)...</option>
                        {COMPANY_EXPERIENCE_TEMPLATES.map((t) => (
                          <option key={t.id} value={t.id}>{t.label}</option>
                        ))}
                      </select>
                    </div>

                    <div className="form-grid">
                      <div className="field">
                        <label>Company / Account *</label>
                        <input
                          className="input"
                          value={expCompanyName}
                          onChange={(e) => setExpCompanyName(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>Link CRM Company (Optional)</label>
                        <select
                          className="select"
                          value={expCompanyId}
                          onChange={(e) => {
                            setExpCompanyId(e.target.value);
                            const comp = companies.find((c) => c.id === e.target.value);
                            if (comp) setExpCompanyName(`ACES Intelligence (${comp.name} Engagement)`);
                          }}
                        >
                          <option value="">— ACES Internal / Prior —</option>
                          {companies.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="field">
                        <label>Confirmed Role Title *</label>
                        <input
                          className="input"
                          value={expRoleTitle}
                          onChange={(e) => setExpRoleTitle(e.target.value)}
                          placeholder="e.g. Speech Evaluation Specialist"
                        />
                      </div>
                      <div className="field">
                        <label>Type</label>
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
                        <label>Start Date (Employee Dates Only)</label>
                        <input
                          className="input"
                          placeholder="YYYY-MM"
                          value={expStartDate}
                          onChange={(e) => setExpStartDate(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label>End Date</label>
                        <input
                          className="input"
                          placeholder="Present"
                          value={expEndDate}
                          onChange={(e) => setExpEndDate(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="field">
                      <label>Relevant ACES Project Categories</label>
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

                    <div className="field">
                      <label>Confirmed Individual Highlights (one per line — no team metrics)</label>
                      <textarea
                        className="textarea"
                        style={{ minHeight: 68 }}
                        value={expHighlights}
                        onChange={(e) => setExpHighlights(e.target.value)}
                      />
                    </div>

                    <div className="form-grid">
                      <input
                        className="input"
                        placeholder="Tools used (comma separated)"
                        value={expTools}
                        onChange={(e) => setExpTools(e.target.value)}
                      />
                      <input
                        className="input"
                        placeholder="Languages used (comma separated)"
                        value={expLanguages}
                        onChange={(e) => setExpLanguages(e.target.value)}
                      />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                        <input
                          type="checkbox"
                          checked={expConfirmed}
                          onChange={(e) => setExpConfirmed(e.target.checked)}
                        />
                        Confirmed by employee work record
                      </label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowAddExp(false)}>
                          Cancel
                        </button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={handleAddExperienceItem}>
                          Add Experience
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {workExperiences.map((exp) => (
                  <div key={exp.id} className="project-resume-card" style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div style={{ fontSize: 12.5 }}>
                        <strong>{exp.role_title}</strong> — {exp.company_name}{' '}
                        {(exp.start_date || exp.end_date) && (
                          <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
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
                        <Trash2 size={13} />
                      </button>
                    </div>
                    {exp.highlights.length > 0 && (
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--muted)' }}>
                        {exp.highlights.map((h, i) => (
                          <li key={i}>{h}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </section>

              {/* Master Resume Editor & Upload */}
              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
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
                    <span className="kicker">MASTER RESUME (SOURCE OF TRUTH)</span>
                    <h3 className="card-title" style={{ marginTop: 2 }}>
                      Resume Content{' '}
                      <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500 }}>
                        ({masterWords} words{resumeFilename ? ` · ${resumeFilename}` : ''})
                      </span>
                    </h3>
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                      style={{ display: 'none' }}
                      onChange={handleResumeFileUpload}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={extractingFile}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={13} />{' '}
                      {extractingFile ? 'Extracting…' : 'Upload PDF / TXT / MD'}
                    </button>
                    {resumeText.trim() && (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={async () => {
                            await navigator.clipboard.writeText(resumeText);
                            onToast?.('Copied master resume to clipboard.');
                          }}
                        >
                          <Copy size={13} /> Copy
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => exportPdf(resumeText)}
                        >
                          <Download size={13} /> PDF
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => printResume(resumeText)}
                        >
                          <Printer size={13} /> Print
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 7,
                    fontSize: 12,
                    color: 'var(--muted)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={autoFillFromUpload}
                    onChange={(e) => setAutoFillFromUpload(e.target.checked)}
                  />
                  Auto-fill blank profile fields (email, domain, credentials, skills) when uploading a resume
                </label>

                {extractingFile && (
                  <AcesLoader
                    variant="compact"
                    title="Reading uploaded resume with Gemini…"
                    estimatedMs={4000}
                    steps={[
                      'Parsing document structure…',
                      'Transcribing experience & credentials…',
                      'Detecting profile metadata…',
                    ]}
                  />
                )}

                <textarea
                  className="textarea mono"
                  style={{ minHeight: 280, fontSize: 12.5, lineHeight: 1.55 }}
                  value={resumeText}
                  onChange={(e) => setResumeText(e.target.value)}
                  placeholder="Paste full master resume here (Markdown or plain text), or upload a PDF/TXT/MD file above…"
                />

                <div className="field">
                  <label>Internal Placement Notes</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 68 }}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Pod allocation notes, shift availability, client feedback…"
                  />
                </div>
              </section>
            </form>
          )}

          {/* ==================== TAB 2: AI RESUME TAILOR ==================== */}
          {activeTab === 'tailor' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {!hasGeminiKey && (
                <div className="banner banner-warn">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Gemini API Key Not Configured.</strong> Go to{' '}
                    <strong>Team &amp; Settings → Gemini AI</strong> to add your Gemini API key
                    before running AI resume tailoring.
                  </div>
                </div>
              )}

              <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div>
                    <span className="kicker">GEMINI RESUME TAILORING ENGINE</span>
                    <h3 className="card-title" style={{ marginTop: 2 }}>
                      Tailor {employee.full_name}&apos;s Resume for a Specific Project
                    </h3>
                  </div>
                  <span className="pill mono" style={{ fontSize: 11 }}>
                    Source: {masterWords} words
                  </span>
                </div>

                {/* CRM Context Picker */}
                <div className="form-grid">
                  <div className="field">
                    <label>Target Project / Role Title</label>
                    <input
                      className="input"
                      value={projectTitle}
                      onChange={(e) => setProjectTitle(e.target.value)}
                      placeholder="e.g. MedSight Clinical VLM Safety Pod"
                    />
                  </div>
                  <div className="field">
                    <label>Optional: Pull Context from CRM Company / Partner</label>
                    <select
                      className="select"
                      value={crmContextKey}
                      onChange={(e) => applyCrmContext(e.target.value)}
                    >
                      <option value="">— Manual / Custom Project —</option>
                      {companies.length > 0 && (
                        <optgroup label="CRM Companies">
                          {companies.slice(0, 60).map((c) => (
                            <option key={c.id} value={`company:${c.id}`}>
                              {c.name}{c.industry ? ` (${c.industry})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {partners.length > 0 && (
                        <optgroup label="Active Partners">
                          {partners.map((p) => (
                            <option key={p.id} value={`partner:${p.id}`}>
                              {p.partner_name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                </div>

                {/* Tailoring Mode Pills */}
                <div className="field">
                  <label>Tailoring Style</label>
                  <div className="chip-group">
                    {TAILOR_MODE_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`chip-toggle ${tailoringMode === m.id ? 'selected' : ''}`}
                        title={m.hint}
                        onClick={() => setTailoringMode(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <span className="hint">
                    {TAILOR_MODE_OPTIONS.find((m) => m.id === tailoringMode)?.hint}
                  </span>
                </div>

                {/* Job Description */}
                <div className="field">
                  <label>Job Description / Project Requirements</label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 130 }}
                    value={jobDescription}
                    onChange={(e) => setJobDescription(e.target.value)}
                    placeholder="Paste the client's job description, SOW requirements, or project brief here…"
                  />
                </div>

                {/* Custom Prompt + Quick Chips */}
                <div className="field">
                  <label>Custom Prompt Instructions (How Gemini Should Edit the Resume)</label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                    {QUICK_PROMPT_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ fontSize: 11.5, minHeight: 28, padding: '4px 10px' }}
                        onClick={() => setCustomPrompt(preset.prompt)}
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 82 }}
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder="e.g. Omit unrelated roles, highlight PRC license & SOAP QA metrics, position as the best hire for this clinical AI evaluation sprint…"
                  />
                </div>

                {tailorErr && (
                  <div className="banner banner-danger">
                    <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{tailorErr}</span>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!hasGeminiKey || tailoring}
                    onClick={handleRunTailor}
                  >
                    <Sparkles size={14} />{' '}
                    {tailoring ? 'Tailoring Resume…' : 'Tailor Resume with Gemini'}
                  </button>
                </div>

                {tailoring && (
                  <AcesLoader
                    variant="compact"
                    title={`Tailoring ${employee.full_name}'s resume with Gemini…`}
                    estimatedMs={6500}
                    steps={[
                      'Matching master resume against job description…',
                      'Omitting unnecessary or off-domain experiences…',
                      'Sharpening best-hire narrative & impact bullets…',
                    ]}
                  />
                )}
              </section>

              {/* Tailored Result Output */}
              {tailorResult && (
                <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span
                          className={`pill mono ${
                            tailorResult.match_score >= 80
                              ? 'pill-ok'
                              : tailorResult.match_score >= 60
                                ? 'pill-blue'
                                : 'pill-warn'
                          }`}
                        >
                          {tailorResult.match_score}% Project Match
                        </span>
                        <span className="pill mono" style={{ fontSize: 11 }}>
                          {tailorResult.omitted_experiences.length} Omitted
                        </span>
                        <span className="pill mono" style={{ fontSize: 11 }}>
                          {tailorResult.model}
                        </span>
                        {versionSaved && (
                          <span className="pill pill-ok" style={{ fontSize: 11 }}>
                            <CheckCircle2 size={11} /> Saved to Versions
                          </span>
                        )}
                      </div>
                      <h3 style={{ margin: '8px 0 4px', fontSize: 17, color: 'var(--ink)' }}>
                        {tailorResult.tailored_headline}
                      </h3>
                      {tailorResult.tailored_summary && (
                        <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                          {tailorResult.tailored_summary}
                        </p>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={savingVersion}
                        onClick={handleSaveVersion}
                      >
                        <Save size={13} />{' '}
                        {savingVersion ? 'Saving…' : versionSaved ? 'Save Updated Copy' : 'Save Version'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          exportPdf(
                            editedMarkdown || tailorResult.tailored_resume_markdown,
                            tailorResult.tailored_headline,
                            projectTitle || 'Tailored'
                          )
                        }
                      >
                        <Download size={13} /> Download PDF
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          previewPdf(
                            editedMarkdown || tailorResult.tailored_resume_markdown,
                            tailorResult.tailored_headline,
                            projectTitle || 'Tailored'
                          )
                        }
                      >
                        <Eye size={13} /> Preview PDF
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          printResume(
                            editedMarkdown || tailorResult.tailored_resume_markdown,
                            tailorResult.tailored_headline,
                            projectTitle || 'Tailored'
                          )
                        }
                      >
                        <Printer size={13} /> Print
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            editedMarkdown || tailorResult.tailored_resume_markdown
                          );
                          onToast?.('Copied tailored resume to clipboard.');
                        }}
                      >
                        <Copy size={13} /> Copy
                      </button>
                    </div>
                  </div>

                  {/* Why Best Hire Callout */}
                  {tailorResult.why_best_hire.length > 0 && (
                    <div
                      className="banner banner-ok"
                      style={{ flexDirection: 'column', gap: 6 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                        <strong style={{ color: 'var(--ink)' }}>
                          Why {employee.full_name} Is the Best Hire for This Project
                        </strong>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                          onClick={async () => {
                            await navigator.clipboard.writeText(
                              tailorResult.why_best_hire.map((b) => `• ${b}`).join('\n')
                            );
                            onToast?.('Copied best-hire talking points.');
                          }}
                        >
                          <Copy size={11} /> Copy Pitch Points
                        </button>
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                        {tailorResult.why_best_hire.map((point, idx) => (
                          <li key={idx} style={{ marginBottom: 3 }}>
                            {point}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Result Sub-tabs */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <div className="tabs">
                      <button
                        type="button"
                        className={`tab-btn ${resultSubTab === 'resume' ? 'active' : ''}`}
                        onClick={() => setResultSubTab('resume')}
                      >
                        <FileText size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                        Tailored Resume (Editable)
                      </button>
                      <button
                        type="button"
                        className={`tab-btn ${resultSubTab === 'audit' ? 'active' : ''}`}
                        onClick={() => setResultSubTab('audit')}
                      >
                        Omitted ({tailorResult.omitted_experiences.length}) &amp; Audit
                      </button>
                      <button
                        type="button"
                        className={`tab-btn ${resultSubTab === 'compare' ? 'active' : ''}`}
                        onClick={() => setResultSubTab('compare')}
                      >
                        <Columns2 size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                        Side-by-Side Compare
                      </button>
                    </div>

                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={handleApplyTailoredToMaster}
                    >
                      Replace Master Resume
                    </button>
                  </div>

                  {resultSubTab === 'resume' && (
                    <div className="field">
                      <textarea
                        className="textarea mono"
                        style={{ minHeight: 340, fontSize: 12.5, lineHeight: 1.55 }}
                        value={editedMarkdown}
                        onChange={(e) => {
                          setEditedMarkdown(e.target.value);
                          setVersionSaved(false);
                        }}
                      />
                    </div>
                  )}

                  {resultSubTab === 'audit' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div>
                        <p className="kicker" style={{ marginBottom: 8 }}>
                          OMITTED UNNECESSARY EXPERIENCES ({tailorResult.omitted_experiences.length})
                        </p>
                        {tailorResult.omitted_experiences.length === 0 ? (
                          <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                            No experiences needed to be omitted for this role.
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {tailorResult.omitted_experiences.map((om, idx) => (
                              <div key={idx} className="omitted-item-card">
                                <strong style={{ fontSize: 13, color: 'var(--danger)' }}>
                                  Omitted: {om.item}
                                </strong>
                                <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>
                                  {om.reason}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {tailorResult.highlighted_skills.length > 0 && (
                        <div>
                          <p className="kicker" style={{ marginBottom: 8 }}>
                            PROJECT-MATCHED SKILLS HIGHLIGHTED
                          </p>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {tailorResult.highlighted_skills.map((sk) => (
                              <span key={sk} className="pill pill-blue">
                                {sk}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {tailorResult.key_changes.length > 0 && (
                        <div>
                          <p className="kicker" style={{ marginBottom: 6 }}>
                            KEY TAILORING IMPROVEMENTS MADE
                          </p>
                          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--ink-2)' }}>
                            {tailorResult.key_changes.map((chg, idx) => (
                              <li key={idx} style={{ marginBottom: 4 }}>
                                {chg}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {tailorResult.missing_or_watchout_gaps.length > 0 && (
                        <div className="banner banner-warn" style={{ flexDirection: 'column', gap: 4 }}>
                          <strong>Honest Gaps / Watchouts (Not Fabricated):</strong>
                          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                            {tailorResult.missing_or_watchout_gaps.map((g, idx) => (
                              <li key={idx}>{g}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {resultSubTab === 'compare' && (
                    <div className="resume-compare-grid">
                      <div>
                        <div className="kpi-label" style={{ marginBottom: 6 }}>
                          Master Resume ({masterWords} words)
                        </div>
                        <div className="resume-preview-box mono">{resumeText}</div>
                      </div>
                      <div>
                        <div className="kpi-label" style={{ marginBottom: 6, color: 'var(--blue)' }}>
                          Tailored Resume ({countWords(editedMarkdown)} words)
                        </div>
                        <div className="resume-preview-box mono" style={{ background: '#fff' }}>
                          {editedMarkdown}
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              )}
            </div>
          )}

          {/* ==================== TAB 3: SAVED VERSIONS ==================== */}
          {activeTab === 'versions' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {(() => {
                const empProjResumes = projectResumes
                  .filter((pr) => pr.employee_id === employee.id)
                  .sort((a, b) => b.version - a.version || b.generated_at.localeCompare(a.generated_at));
                const projById = new Map(projects.map((p) => [p.id, p]));
                if (empProjResumes.length === 0) return null;
                return (
                  <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span className="kicker">FINALIZED PROJECT RESUMES ({empProjResumes.length})</span>
                    {empProjResumes.map((pr) => {
                      const freshness = evaluateResumeFreshness(pr, employee, projById.get(pr.project_id));
                      return (
                        <div
                          key={pr.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                            padding: '8px 10px',
                            borderRadius: 8,
                            border: '1px solid var(--line)',
                            background: 'var(--bg)',
                          }}
                        >
                          <div style={{ fontSize: 12.5 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong>{pr.project_name}</strong>
                              <span className="pill pill-blue mono">v{pr.version}</span>
                              {freshness.needs_regeneration && (
                                <span className="pill pill-warn">Needs Regeneration</span>
                              )}
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                              {pr.target_role_label} · {formatShortDate(pr.generated_at)}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <a
                              className="btn btn-secondary btn-sm"
                              href={`/project-resumes/${pr.id}/preview`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Eye size={12} /> Preview
                            </a>
                            <a
                              className="btn btn-secondary btn-sm"
                              href={`/api/project-resumes/${pr.id}/pdf`}
                              download={pr.filename}
                            >
                              <Download size={12} /> PDF
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </section>
                );
              })()}

              {versions.length === 0 ? (
                <section className="card card-pad" style={{ textAlign: 'center', padding: 32 }}>
                  <p style={{ margin: '0 0 12px', color: 'var(--muted)', fontSize: 13.5 }}>
                    No tailored resume versions saved yet for {employee.full_name}.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setActiveTab('tailor')}
                  >
                    <Sparkles size={13} /> Create First Tailored Resume
                  </button>
                </section>
              ) : (
                versions.map((ver) => (
                  <section
                    key={ver.id}
                    className="card card-pad"
                    style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span className="pill pill-ok mono">{ver.result.match_score}% Match</span>
                          <span className="pill">{ver.tailoring_mode}</span>
                          {ver.company_name && (
                            <span className="pill pill-blue">{ver.company_name}</span>
                          )}
                          <span className="pill mono" style={{ fontSize: 11 }}>
                            {ver.result.omitted_experiences.length} omitted
                          </span>
                        </div>
                        <h4 style={{ margin: '6px 0 2px', fontSize: 15, color: 'var(--ink)' }}>
                          {ver.project_title}
                        </h4>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                          Saved {formatShortDate(ver.created_at)}
                          {ver.created_by_name ? ` by ${ver.created_by_name}` : ''} ·{' '}
                          {ver.result.model}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => loadSavedVersionIntoTailor(ver)}
                        >
                          Open in Tailor
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            exportPdf(
                              ver.result.tailored_resume_markdown,
                              ver.result.tailored_headline,
                              ver.project_title
                            )
                          }
                        >
                          <Download size={13} /> PDF
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            previewPdf(
                              ver.result.tailored_resume_markdown,
                              ver.result.tailored_headline,
                              ver.project_title
                            )
                          }
                          title="Preview formatted PDF in a new tab"
                        >
                          <Eye size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            printResume(
                              ver.result.tailored_resume_markdown,
                              ver.result.tailored_headline,
                              ver.project_title
                            )
                          }
                        >
                          <Printer size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={async () => {
                            await navigator.clipboard.writeText(ver.result.tailored_resume_markdown);
                            onToast?.('Copied saved resume version.');
                          }}
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ color: 'var(--danger)' }}
                          onClick={() => handleDeleteVersion(ver.id)}
                          title="Delete saved version"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {ver.result.tailored_headline && (
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-2)' }}>
                        {ver.result.tailored_headline}
                      </div>
                    )}
                    {ver.result.omitted_experiences.length > 0 && (
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        <strong>Omitted:</strong>{' '}
                        {ver.result.omitted_experiences.map((o) => o.item).join(' · ')}
                      </div>
                    )}
                  </section>
                ))
              )}
            </div>
          )}
        </div>

        <div className="drawer-foot" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={async () => {
              if (
                window.confirm(
                  `Delete employee "${employee.full_name}" and all ${versions.length} tailored resume version(s)?`
                )
              ) {
                await onDeleteEmployee(employee.id);
                onClose();
              }
            }}
          >
            <Trash2 size={13} /> Delete Employee
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Done
            </button>
            {activeTab === 'profile' && (
              <button
                type="submit"
                form="employee-profile-form"
                className="btn btn-primary"
                disabled={savingProfile}
              >
                <Save size={14} /> {savingProfile ? 'Saving…' : 'Save Profile & Resume'}
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
