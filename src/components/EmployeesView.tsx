'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Mail,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import { normalizeEmail, parseCsv, toCsv, todayIsoDate } from '@/lib/constants';
import {
  looksLikeRawEmailHandle,
  parseEmailProfileInput,
} from '@/lib/email-profile';
import {
  ACES_EMPLOYEE_TEMPLATE_CSV,
  buildEmployeeRowsFromParsed,
  detectEmployeeCsvColumns,
  EMPLOYEE_AVAILABILITY_MAP,
  EMPLOYEE_AVAILABILITY_OPTIONS,
  EMPLOYEE_DOMAIN_PRESETS,
  type EmployeeColumnMap,
  EMPTY_EMPLOYEE_COL_MAP,
  parsePastedEmployeeTable,
  parseSkillsList,
} from '@/lib/employee-csv';
import type { ExtractedResumeProfileFields } from '@/lib/gemini-resume';
import type {
  EmployeeAvailability,
  EmployeeDrawerTab,
  EmployeeRecord,
} from '@/lib/types';

interface EmployeesViewProps {
  employees: EmployeeRecord[];
  hasGeminiKey: boolean;
  onOpenEmployee: (employeeId: string, tab?: EmployeeDrawerTab) => void;
  onOpenProjects?: () => void;
  onCreateEmployee: (payload: Record<string, unknown>) => Promise<EmployeeRecord | void>;
  onDeleteEmployee: (id: string) => Promise<void>;
  onBatchDeleteEmployees: (ids: string[]) => Promise<void>;
  onBatchUpdateEmployees: (payload: {
    action: 'update_status' | 'update_domain';
    ids: string[];
    availability?: EmployeeAvailability;
    domain?: string;
  }) => Promise<void>;
  onImportEmployees: (payload: Record<string, unknown>) => Promise<{
    createdCount: number;
    mergedCount: number;
    duplicateCount: number;
    errorCount: number;
  }>;
  onRefreshWorkspace?: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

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

export default function EmployeesView({
  employees,
  hasGeminiKey,
  onOpenEmployee,
  onOpenProjects,
  onCreateEmployee,
  onDeleteEmployee,
  onBatchDeleteEmployees,
  onBatchUpdateEmployees,
  onImportEmployees,
  onRefreshWorkspace,
  onToast,
}: EmployeesViewProps) {
  const addResumeInputRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState('all');
  const [resumeFilter, setResumeFilter] = useState<'all' | 'has_resume' | 'missing_resume'>('all');

  // Bulk selection & actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<EmployeeAvailability>('available');
  const [bulkDomain, setBulkDomain] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [resolvingBulkEmail, setResolvingBulkEmail] = useState(false);

  // Add Employee Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [domain, setDomain] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [availability, setAvailability] = useState<EmployeeAvailability>('available');
  const [experienceYears, setExperienceYears] = useState('');
  const [location, setLocation] = useState('');
  const [hourlyRate, setHourlyRate] = useState('');
  const [phone, setPhone] = useState('');
  const [credentials, setCredentials] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [resumeUrl, setResumeUrl] = useState('');
  const [resumeFilename, setResumeFilename] = useState('');
  const [resumeText, setResumeText] = useState('');
  const [notes, setNotes] = useState('');
  const [extractingAddFile, setExtractingAddFile] = useState(false);
  const [resolvingAddEmail, setResolvingAddEmail] = useState(false);
  const [savingAdd, setSavingAdd] = useState(false);
  const [addErr, setAddErr] = useState('');

  // Mass Import Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importMode, setImportMode] = useState<'csv' | 'paste'>('csv');
  const [importFilename, setImportFilename] = useState('');
  const [importHeaders, setImportHeaders] = useState<string[]>([]);
  const [importRows, setImportRows] = useState<string[][]>([]);
  const [colMap, setColMap] = useState<EmployeeColumnMap>(EMPTY_EMPLOYEE_COL_MAP);
  const [showColumnMapper, setShowColumnMapper] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [dupStrategy, setDupStrategy] = useState<'skip' | 'merge'>('skip');
  const [importing, setImporting] = useState(false);
  const [importErr, setImportErr] = useState('');

  const allDomains = useMemo(() => {
    const set = new Set<string>(EMPLOYEE_DOMAIN_PRESETS);
    for (const emp of employees) {
      if (emp.domain?.trim()) set.add(emp.domain.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [employees]);

  const stats = useMemo(() => {
    const total = employees.length;
    const availableCount = employees.filter((e) => e.availability === 'available').length;
    const withResume = employees.filter((e) => Boolean(e.resume_text?.trim())).length;
    const totalTailored = employees.reduce(
      (sum, e) => sum + (e.tailored_resumes?.length || 0),
      0
    );
    return { total, availableCount, withResume, totalTailored };
  }, [employees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (domainFilter !== 'all' && emp.domain.trim() !== domainFilter) return false;
      if (availabilityFilter !== 'all' && emp.availability !== availabilityFilter) return false;
      const hasRes = Boolean(emp.resume_text?.trim());
      if (resumeFilter === 'has_resume' && !hasRes) return false;
      if (resumeFilter === 'missing_resume' && hasRes) return false;

      if (q) {
        const hay = [
          emp.full_name,
          emp.email,
          emp.domain,
          emp.role_title,
          emp.credentials,
          emp.location,
          emp.skills.join(' '),
          emp.resume_text.slice(0, 2000),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [employees, search, domainFilter, availabilityFilter, resumeFilter]);

  const visibleIdSet = useMemo(() => new Set(filtered.map((e) => e.id)), [filtered]);
  const selectedVisibleCount = useMemo(
    () => selectedIds.filter((id) => visibleIdSet.has(id)).length,
    [selectedIds, visibleIdSet]
  );
  const allVisibleSelected = filtered.length > 0 && selectedVisibleCount === filtered.length;
  const emailOnlyIds = useMemo(
    () =>
      employees
        .filter((e) => e.email && looksLikeRawEmailHandle(e.full_name, e.email))
        .map((e) => e.id),
    [employees]
  );
  const pullTargetIds = useMemo(() => {
    if (selectedIds.length > 0) {
      return selectedIds.filter((id) => Boolean(employees.find((e) => e.id === id)?.email));
    }
    return emailOnlyIds;
  }, [selectedIds, employees, emailOnlyIds]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIdSet.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const emp of filtered) next.add(emp.id);
      setSelectedIds(Array.from(next));
    }
  }

  function resetAddModal() {
    setFullName('');
    setEmail('');
    setDomain('');
    setRoleTitle('');
    setAvailability('available');
    setExperienceYears('');
    setLocation('');
    setHourlyRate('');
    setPhone('');
    setCredentials('');
    setSkillsText('');
    setLinkedinUrl('');
    setPortfolioUrl('');
    setResumeUrl('');
    setResumeFilename('');
    setResumeText('');
    setNotes('');
    setAddErr('');
  }

  function handleAddEmailChange(val: string) {
    if (val.includes('<') && val.includes('@')) {
      const parsed = parseEmailProfileInput(val);
      if (parsed.email) {
        setEmail(parsed.email);
        if (
          parsed.explicitDisplayName &&
          (!fullName.trim() || looksLikeRawEmailHandle(fullName, parsed.email))
        ) {
          setFullName(parsed.explicitDisplayName);
        } else if (!fullName.trim() && parsed.derivedName) {
          setFullName(parsed.derivedName);
        }
        return;
      }
    }
    setEmail(val);
    const parsed = parseEmailProfileInput(val);
    if (parsed.email && (!fullName.trim() || looksLikeRawEmailHandle(fullName, parsed.email))) {
      setFullName(parsed.derivedName);
    }
  }

  async function handleResolveAddEmail() {
    if (!email.trim()) {
      setAddErr('Enter an email address first to look up profile information.');
      return;
    }
    setAddErr('');
    setResolvingAddEmail(true);
    try {
      const res = await fetch('/api/employees/resolve-email-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), use_ai: true }),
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
        error?: string;
      };
      if (!res.ok || !json.resolved) {
        setAddErr(json.error || `Could not resolve profile from email (HTTP ${res.status}).`);
        return;
      }
      const r = json.resolved;
      if (r.email) setEmail(r.email);
      if (
        r.full_name &&
        (!fullName.trim() ||
          looksLikeRawEmailHandle(fullName, r.email) ||
          r.source !== 'email_handle')
      ) {
        setFullName(r.full_name);
      }
      if (!location.trim() && r.location) setLocation(r.location);
      if (!roleTitle.trim() && r.role_title) setRoleTitle(r.role_title);
      if (!linkedinUrl.trim() && r.linkedin_url) setLinkedinUrl(r.linkedin_url);
      if (!portfolioUrl.trim() && r.portfolio_url) setPortfolioUrl(r.portfolio_url);
      if (!phone.trim() && r.phone) setPhone(r.phone);
      onToast(`Pulled "${r.full_name}" (${r.source_label}).`);
    } catch (err) {
      setAddErr(err instanceof Error ? err.message : 'Email lookup failed.');
    } finally {
      setResolvingAddEmail(false);
    }
  }

  async function handleBulkResolveEmails() {
    if (pullTargetIds.length === 0) return;
    setResolvingBulkEmail(true);
    try {
      const res = await fetch('/api/employees/resolve-email-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_ids: pullTargetIds,
          apply: true,
          use_ai: true,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        updatedCount?: number;
        totalChecked?: number;
        error?: string;
      };
      if (!res.ok) {
        onToast(json.error || `Batch email lookup failed (HTTP ${res.status}).`, true);
        return;
      }
      await onRefreshWorkspace?.();
      onToast(
        `Updated ${json.updatedCount ?? 0} of ${json.totalChecked ?? pullTargetIds.length} employee profile(s) from email info.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to pull names from email.', true);
    } finally {
      setResolvingBulkEmail(false);
    }
  }

  async function handleAddResumeUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAddErr('');
    setExtractingAddFile(true);
    try {
      const lower = file.name.toLowerCase();
      const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
      const isText =
        file.type === 'text/plain' ||
        file.type === 'text/markdown' ||
        lower.endsWith('.txt') ||
        lower.endsWith('.md');

      if (!isPdf && !isText) {
        setAddErr('Upload a .pdf, .txt, or .md resume file.');
        return;
      }
      if (file.size > 7 * 1024 * 1024) {
        setAddErr('Resume file exceeds 7 MB limit.');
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
        setAddErr(json.error || `Could not extract resume (HTTP ${res.status}).`);
        return;
      }

      setResumeText(json.resume_text);
      setResumeFilename(file.name);
      const ef = json.extracted_fields || {};
      if (!fullName.trim() && ef.full_name) setFullName(ef.full_name);
      if (!email.trim() && ef.email) setEmail(ef.email);
      if (!domain.trim() && ef.domain) setDomain(ef.domain);
      if (!roleTitle.trim() && ef.role_title) setRoleTitle(ef.role_title);
      if (!credentials.trim() && ef.credentials) setCredentials(ef.credentials);
      if (!location.trim() && ef.location) setLocation(ef.location);
      if (!experienceYears.trim() && ef.experience_years != null) {
        setExperienceYears(String(ef.experience_years));
      }
      if (!phone.trim() && ef.phone) setPhone(ef.phone);
      if (!linkedinUrl.trim() && ef.linkedin_url) setLinkedinUrl(ef.linkedin_url);
      if (!portfolioUrl.trim() && ef.portfolio_url) setPortfolioUrl(ef.portfolio_url);
      if (!skillsText.trim() && ef.skills && ef.skills.length > 0) {
        setSkillsText(ef.skills.join(', '));
      }

      onToast(`Extracted ${countWords(json.resume_text)} words from ${file.name}.`);
    } catch (err) {
      setAddErr(err instanceof Error ? err.message : 'Failed to parse resume file.');
    } finally {
      setExtractingAddFile(false);
      e.target.value = '';
    }
  }

  async function handleSaveNewEmployee(e: React.FormEvent) {
    e.preventDefault();
    setAddErr('');
    const parsedEmail = email.trim() ? parseEmailProfileInput(email) : null;
    const effectiveEmail = parsedEmail?.email || email.trim();
    const effectiveName = fullName.trim() || parsedEmail?.derivedName || '';
    if (!effectiveName) {
      setAddErr('Provide either a Full Name or an Email address.');
      return;
    }
    setSavingAdd(true);
    try {
      await onCreateEmployee({
        full_name: effectiveName,
        email: effectiveEmail,
        domain: domain.trim(),
        role_title: roleTitle.trim(),
        availability,
        experience_years: experienceYears.trim() ? Number(experienceYears) : null,
        location: location.trim(),
        hourly_rate: hourlyRate.trim(),
        phone: phone.trim(),
        credentials: credentials.trim(),
        skills: parseSkillsList(skillsText),
        linkedin_url: linkedinUrl.trim(),
        portfolio_url: portfolioUrl.trim(),
        resume_url: resumeUrl.trim(),
        resume_filename: resumeFilename.trim(),
        resume_text: resumeText.trim(),
        notes: notes.trim(),
      });
      setShowAddModal(false);
      resetAddModal();
    } catch (err) {
      setAddErr(err instanceof Error ? err.message : 'Could not save employee.');
    } finally {
      setSavingAdd(false);
    }
  }

  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    const namesPreview = employees
      .filter((e) => selectedIds.includes(e.id))
      .slice(0, 4)
      .map((e) => e.full_name)
      .join(', ');
    const moreCount = Math.max(0, selectedIds.length - 4);
    const suffix = moreCount > 0 ? ` and ${moreCount} more` : '';
    if (
      !window.confirm(
        `Permanently delete ${selectedIds.length} selected employee(s) (${namesPreview}${suffix}) and all their tailored resume versions?`
      )
    ) {
      return;
    }
    setBulkBusy(true);
    try {
      await onBatchDeleteEmployees(selectedIds);
      setSelectedIds([]);
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkStatus() {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      await onBatchUpdateEmployees({
        action: 'update_status',
        ids: selectedIds,
        availability: bulkStatus,
      });
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkDomain() {
    if (selectedIds.length === 0 || !bulkDomain.trim()) return;
    setBulkBusy(true);
    try {
      await onBatchUpdateEmployees({
        action: 'update_domain',
        ids: selectedIds,
        domain: bulkDomain.trim(),
      });
      setBulkDomain('');
    } finally {
      setBulkBusy(false);
    }
  }

  // Mass Import handlers
  function resetImportModal() {
    setImportFilename('');
    setImportHeaders([]);
    setImportRows([]);
    setColMap(EMPTY_EMPLOYEE_COL_MAP);
    setShowColumnMapper(false);
    setPasteText('');
    setImportErr('');
  }

  async function loadCsvFile(file: File) {
    setImportErr('');
    const text = await file.text();
    const { headers, rows } = parseCsv(text);
    if (headers.length === 0 || rows.length === 0) {
      setImportErr('CSV file appears empty or missing data rows.');
      return;
    }
    setImportFilename(file.name);
    setImportHeaders(headers);
    setImportRows(rows);
    setColMap(detectEmployeeCsvColumns(headers));
  }

  function handlePasteTextChange(val: string) {
    setPasteText(val);
    setImportErr('');
    if (!val.trim()) {
      setImportHeaders([]);
      setImportRows([]);
      setColMap(EMPTY_EMPLOYEE_COL_MAP);
      return;
    }
    const { headers, rows } = parsePastedEmployeeTable(val);
    setImportFilename('employees-bulk-paste.csv');
    setImportHeaders(headers);
    setImportRows(rows);
    setColMap(detectEmployeeCsvColumns(headers));
  }

  const existingEmailSet = useMemo(
    () => new Set(employees.filter((e) => e.email).map((e) => normalizeEmail(e.email))),
    [employees]
  );

  const importPreview = useMemo(() => {
    const mapped = buildEmployeeRowsFromParsed(importRows, colMap);
    const previewRows = mapped.slice(0, 6).map((row) => {
      const emailClean = normalizeEmail(row.email);
      const isDup = Boolean(emailClean && existingEmailSet.has(emailClean));
      return {
        row,
        emailClean,
        isDup,
        skillsCount: parseSkillsList(row.skills).length,
      };
    });
    const dupCount = mapped.filter((r) => {
      const em = normalizeEmail(r.email);
      return Boolean(em && existingEmailSet.has(em));
    }).length;
    return {
      mapped,
      previewRows,
      validCount: mapped.length,
      dupCount,
    };
  }, [importRows, colMap, existingEmailSet]);

  async function handleConfirmMassImport() {
    if (importPreview.mapped.length === 0) {
      setImportErr('No valid employee rows found. Map at least Full Name or Email.');
      return;
    }
    setImporting(true);
    setImportErr('');
    try {
      const res = await onImportEmployees({
        filename: importFilename || 'employees-mass-import.csv',
        rows: importPreview.mapped,
        duplicateStrategy: dupStrategy,
      });
      setShowImportModal(false);
      resetImportModal();
      onToast(
        `Imported ${res.createdCount} employee(s)` +
          (res.mergedCount > 0 ? `, merged ${res.mergedCount}` : '') +
          (res.duplicateCount - res.mergedCount > 0
            ? `, skipped ${res.duplicateCount - res.mergedCount} duplicate(s)`
            : '') +
          (res.errorCount > 0 ? `, ${res.errorCount} row error(s)` : '') +
          '.'
      );
    } catch (err) {
      setImportErr(err instanceof Error ? err.message : 'Mass import failed.');
    } finally {
      setImporting(false);
    }
  }

  function handleExportEmployeesCsv() {
    const headers = [
      'Full_Name',
      'Email',
      'Domain',
      'Role_Title',
      'Skills',
      'Credentials',
      'Experience_Years',
      'Location',
      'Availability',
      'Hourly_Rate',
      'Phone',
      'LinkedIn_URL',
      'Portfolio_URL',
      'Resume_URL',
      'Resume_Text',
      'Notes',
    ];
    const rows = filtered.map((e) => [
      e.full_name,
      e.email,
      e.domain,
      e.role_title,
      e.skills.join('; '),
      e.credentials,
      e.experience_years ?? '',
      e.location,
      e.availability,
      e.hourly_rate,
      e.phone,
      e.linkedin_url,
      e.portfolio_url,
      e.resume_url,
      e.resume_text,
      e.notes,
    ]);
    const csv = toCsv(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aces-employees-bench-${todayIsoDate()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadSampleTemplate() {
    const blob = new Blob([ACES_EMPLOYEE_TEMPLATE_CSV], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aces_employees_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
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
            <span className="kicker-muted">TALENT BENCH &amp;</span> EMPLOYEES
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            Manage employees &amp; tailor <span className="serif">resumes.</span>
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>
            Store specialist emails, domains, credentials, and master resumes — then tailor any
            resume for a target project with Gemini.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {onOpenProjects && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenProjects}
            >
              <Sparkles size={15} /> Batch Generate by Project
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              resetImportModal();
              setShowImportModal(true);
            }}
          >
            <Upload size={15} /> Mass Import (CSV / Paste)
          </button>
          <button type="button" className="btn btn-ghost" onClick={handleExportEmployeesCsv}>
            <Download size={15} /> Export CSV
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              resetAddModal();
              setShowAddModal(true);
            }}
          >
            <Plus size={15} /> Add Employee
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="kpi-grid-4" style={{ marginBottom: 16 }}>
        <div className="kpi-card">
          <div className="kpi-label">Total Employees</div>
          <div className="kpi-value mono">{stats.total}</div>
          <div className="kpi-sub">Specialist bench directory</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Available Now</div>
          <div className="kpi-value mono" style={{ color: 'var(--ok)' }}>
            {stats.availableCount}
          </div>
          <div className="kpi-sub">Ready for client pods</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Master Resumes</div>
          <div className="kpi-value mono" style={{ color: 'var(--blue)' }}>
            {stats.withResume}
          </div>
          <div className="kpi-sub">Indexed for AI tailoring</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Tailored Versions</div>
          <div className="kpi-value mono">{stats.totalTailored}</div>
          <div className="kpi-sub">Project-targeted resumes</div>
        </div>
      </section>

      {/* Filter Bar */}
      <div className="filter-bar">
        <div className="search-input-wrap">
          <Search size={15} />
          <input
            className="input"
            placeholder="Search name, email, domain, skills, credentials, or resume…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="select"
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
        >
          <option value="all">All Domains ({allDomains.length})</option>
          {allDomains.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={availabilityFilter}
          onChange={(e) => setAvailabilityFilter(e.target.value)}
        >
          <option value="all">All Availability</option>
          {EMPLOYEE_AVAILABILITY_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          className="select"
          value={resumeFilter}
          onChange={(e) =>
            setResumeFilter(e.target.value as 'all' | 'has_resume' | 'missing_resume')
          }
        >
          <option value="all">All Resumes</option>
          <option value="has_resume">Has Master Resume</option>
          <option value="missing_resume">Missing Resume</option>
        </select>
      </div>

      {/* Bulk Operations Bar */}
      {employees.length > 0 && (
        <div
          className="banner"
          style={{
            marginBottom: 14,
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            background: selectedIds.length > 0 ? 'var(--blue-soft)' : 'var(--paper)',
            borderColor:
              selectedIds.length > 0 ? 'rgba(21, 72, 237, 0.25)' : 'var(--line)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {selectedIds.length > 0 ? (
              <>
                <span className="pill pill-ink mono">{selectedIds.length} selected</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSelectedIds([])}
                >
                  <X size={13} /> Clear
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={filtered.length === 0}
                  onClick={toggleSelectAll}
                >
                  Select All ({filtered.length})
                </button>
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  Check employees below to mass update status, domain, or mass delete.
                </span>
              </>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {selectedIds.length > 0 && (
              <>
                <select
                  className="select"
                  aria-label="Bulk availability status"
                  style={{ width: 150, padding: '6px 9px', fontSize: 12.5 }}
                  value={bulkStatus}
                  onChange={(e) => setBulkStatus(e.target.value as EmployeeAvailability)}
                >
                  {EMPLOYEE_AVAILABILITY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={bulkBusy}
                  onClick={handleBulkStatus}
                >
                  Apply Status
                </button>

                <input
                  className="input"
                  list="employee-bulk-domain-list"
                  style={{ width: 190, padding: '6px 9px', fontSize: 12.5 }}
                  placeholder="Set domain…"
                  value={bulkDomain}
                  onChange={(e) => setBulkDomain(e.target.value)}
                />
                <datalist id="employee-bulk-domain-list">
                  {EMPLOYEE_DOMAIN_PRESETS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={bulkBusy || !bulkDomain.trim()}
                  onClick={handleBulkDomain}
                >
                  Set Domain
                </button>
              </>
            )}

            {pullTargetIds.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={bulkBusy || resolvingBulkEmail}
                onClick={handleBulkResolveEmails}
                title="Derive readable profile names & lookup public info from email-only entries"
              >
                <Sparkles size={13} />{' '}
                {resolvingBulkEmail
                  ? 'Pulling Names…'
                  : `Pull Names from Email (${pullTargetIds.length})`}
              </button>
            )}

            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={bulkBusy || selectedIds.length === 0}
              onClick={handleBulkDelete}
            >
              <Trash2 size={13} />{' '}
              {selectedIds.length > 0
                ? `Mass Delete (${selectedIds.length})`
                : 'Mass Delete'}
            </button>
          </div>
        </div>
      )}

      {/* Employees Table */}
      {filtered.length === 0 ? (
        <div className="card card-pad" style={{ textAlign: 'center', padding: 40 }}>
          <Briefcase size={28} style={{ color: 'var(--blue)', marginBottom: 8 }} />
          <h3 style={{ margin: '0 0 6px', fontSize: 17, color: 'var(--ink)' }}>
            {employees.length === 0
              ? 'No employees in the talent bench yet'
              : 'No employees match the current filters'}
          </h3>
          <p style={{ margin: '0 0 16px', color: 'var(--muted)', fontSize: 13.5 }}>
            Add specialists manually, upload a PDF/TXT/MD resume, or mass import from CSV or
            spreadsheet paste.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                resetImportModal();
                setShowImportModal(true);
              }}
            >
              <Upload size={14} /> Mass Import Employees
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                resetAddModal();
                setShowAddModal(true);
              }}
            >
              <Plus size={14} /> Add Employee
            </button>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 38 }}>
                    <input
                      type="checkbox"
                      aria-label="Select all visible employees"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th>Employee</th>
                  <th>Email &amp; Links</th>
                  <th>Domain &amp; Skills</th>
                  <th>Availability</th>
                  <th>Resume &amp; Tailored</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((emp) => {
                  const isSelected = selectedIds.includes(emp.id);
                  const avail =
                    EMPLOYEE_AVAILABILITY_MAP[emp.availability] ||
                    EMPLOYEE_AVAILABILITY_MAP.available;
                  const wordCount = countWords(emp.resume_text);
                  const tailoredCount = emp.tailored_resumes?.length || 0;

                  return (
                    <tr
                      key={emp.id}
                      className="clickable"
                      onClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest('button, a, input, select, label')) return;
                        onOpenEmployee(emp.id, 'profile');
                      }}
                    >
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${emp.full_name}`}
                          checked={isSelected}
                          onChange={() => toggleSelect(emp.id)}
                        />
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--ink)' }}>{emp.full_name}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                          {emp.role_title || 'Specialist'}
                          {emp.experience_years != null ? ` · ${emp.experience_years} yrs` : ''}
                        </div>
                        {emp.credentials && (
                          <div style={{ fontSize: 11.5, color: 'var(--blue)', marginTop: 2 }}>
                            {emp.credentials}
                          </div>
                        )}
                      </td>
                      <td>
                        {emp.email ? (
                          <a
                            href={`mailto:${emp.email}`}
                            className="mono"
                            style={{ fontSize: 12, color: 'var(--blue)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <Mail size={11} /> {emp.email}
                          </a>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--muted)' }}>No email</span>
                        )}
                        <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                          {emp.location && (
                            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                              {emp.location}
                            </span>
                          )}
                          {emp.linkedin_url && (
                            <a
                              href={emp.linkedin_url}
                              target="_blank"
                              rel="noreferrer"
                              style={{ fontSize: 11, color: 'var(--blue)' }}
                            >
                              LinkedIn <ExternalLink size={10} />
                            </a>
                          )}
                        </div>
                      </td>
                      <td>
                        {emp.domain ? (
                          <span className="pill pill-blue" style={{ marginBottom: 5 }}>
                            {emp.domain}
                          </span>
                        ) : (
                          <span className="pill" style={{ marginBottom: 5 }}>
                            Unassigned Domain
                          </span>
                        )}
                        {emp.skills.length > 0 && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {emp.skills.slice(0, 3).map((sk) => (
                              <span key={sk} className="pill" style={{ fontSize: 10.5 }}>
                                {sk}
                              </span>
                            ))}
                            {emp.skills.length > 3 && (
                              <span className="pill mono" style={{ fontSize: 10.5 }}>
                                +{emp.skills.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`pill ${avail.pillClass}`}>{avail.label}</span>
                        {emp.hourly_rate && (
                          <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                            {emp.hourly_rate}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                          {wordCount > 0 ? (
                            <span className="pill pill-ok mono" style={{ fontSize: 11 }}>
                              <FileText size={11} /> {wordCount} words
                            </span>
                          ) : (
                            <span className="pill pill-warn" style={{ fontSize: 11 }}>
                              No master resume
                            </span>
                          )}
                          {tailoredCount > 0 && (
                            <span className="pill pill-blue mono" style={{ fontSize: 10.5 }}>
                              {tailoredCount} tailored
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => onOpenEmployee(emp.id, 'profile')}
                          >
                            Drawer
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onOpenEmployee(emp.id, 'tailor')}
                            title={
                              hasGeminiKey
                                ? 'Tailor this resume for a project using Gemini'
                                : 'Open AI Resume Tailor (requires Gemini API key in Settings)'
                            }
                          >
                            <Sparkles size={12} /> AI Tailor
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ color: 'var(--danger)' }}
                            title={`Delete ${emp.full_name}`}
                            onClick={async () => {
                              if (
                                window.confirm(
                                  `Delete employee "${emp.full_name}" and all saved resume versions?`
                                )
                              ) {
                                await onDeleteEmployee(emp.id);
                                setSelectedIds((prev) => prev.filter((x) => x !== emp.id));
                              }
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== ADD EMPLOYEE MODAL ==================== */}
      {showAddModal && (
        <div className="overlay">
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">ADD SPECIALIST / EMPLOYEE</p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  New Employee Profile &amp; Master Resume
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowAddModal(false)}
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleSaveNewEmployee}>
              <div className="modal-body">
                {addErr && (
                  <div className="banner banner-danger">
                    <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{addErr}</span>
                  </div>
                )}

                {/* Quick Upload Resume Drop Bar */}
                <div className="dropzone-box">
                  <div>
                    <strong style={{ display: 'block', color: 'var(--ink)', fontSize: 13.5 }}>
                      Quick Start: Upload Resume (.pdf, .txt, .md)
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Extracts full resume text and auto-fills blank profile fields (email, domain,
                      credentials, skills).
                    </span>
                  </div>
                  <div>
                    <input
                      ref={addResumeInputRef}
                      type="file"
                      accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                      style={{ display: 'none' }}
                      onChange={handleAddResumeUpload}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={extractingAddFile}
                      onClick={() => addResumeInputRef.current?.click()}
                    >
                      <Upload size={13} />{' '}
                      {extractingAddFile ? 'Extracting…' : 'Upload Resume File'}
                    </button>
                  </div>
                </div>

                {extractingAddFile && (
                  <AcesLoader
                    variant="compact"
                    title="Extracting resume & profile fields…"
                    estimatedMs={3500}
                  />
                )}

                <div className="form-grid">
                  <div className="field">
                    <label>Full Name (auto-derived from Email if blank)</label>
                    <input
                      className="input"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Dr. Maria Santos, MD"
                    />
                  </div>
                  <div className="field">
                    <label>Email</label>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        className="input"
                        type="text"
                        value={email}
                        onChange={(e) => handleAddEmailChange(e.target.value)}
                        placeholder="maria@acesintelligence.xyz or Maria Santos <maria@gmail.com>"
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={resolvingAddEmail || !email.trim()}
                        onClick={handleResolveAddEmail}
                        title="Pull profile name & available workspace/Gravatar info from email"
                      >
                        <Sparkles size={13} />{' '}
                        {resolvingAddEmail ? 'Looking up…' : 'Lookup'}
                      </button>
                    </div>
                  </div>
                  <div className="field">
                    <label>Domain / Specialization</label>
                    <input
                      className="input"
                      list="add-emp-domains"
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      placeholder="e.g. Clinical & Healthcare AI"
                    />
                    <datalist id="add-emp-domains">
                      {EMPLOYEE_DOMAIN_PRESETS.map((d) => (
                        <option key={d} value={d} />
                      ))}
                    </datalist>
                  </div>
                  <div className="field">
                    <label>Role / Title</label>
                    <input
                      className="input"
                      value={roleTitle}
                      onChange={(e) => setRoleTitle(e.target.value)}
                      placeholder="e.g. Clinical AI Safety Reviewer"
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
                    <label>Years Experience</label>
                    <input
                      className="input"
                      type="number"
                      min="0"
                      max="60"
                      step="0.5"
                      value={experienceYears}
                      onChange={(e) => setExperienceYears(e.target.value)}
                      placeholder="e.g. 5"
                    />
                  </div>
                  <div className="field">
                    <label>Hourly / Pod Rate</label>
                    <input
                      className="input"
                      value={hourlyRate}
                      onChange={(e) => setHourlyRate(e.target.value)}
                      placeholder="e.g. $40/hr"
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
                      placeholder="Manila, PH"
                    />
                  </div>
                  <div className="field">
                    <label>Phone / WhatsApp</label>
                    <input
                      className="input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+63 917 555 0100"
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Credentials / Licenses</label>
                    <input
                      className="input"
                      value={credentials}
                      onChange={(e) => setCredentials(e.target.value)}
                      placeholder="PRC-Licensed MD, Bar-Admitted Attorney, etc."
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Skills (comma-separated)</label>
                    <input
                      className="input"
                      value={skillsText}
                      onChange={(e) => setSkillsText(e.target.value)}
                      placeholder="SOAP Note QA, Medical VLM Reasoning, Python"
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
                    <label>Portfolio / Resume Link</label>
                    <input
                      className="input"
                      value={resumeUrl || portfolioUrl}
                      onChange={(e) => {
                        setResumeUrl(e.target.value);
                        setPortfolioUrl(e.target.value);
                      }}
                      placeholder="https://..."
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Master Resume Text</label>
                    <textarea
                      className="textarea mono"
                      style={{ minHeight: 160, fontSize: 12.5 }}
                      value={resumeText}
                      onChange={(e) => setResumeText(e.target.value)}
                      placeholder="Paste master resume text or upload a file above…"
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Notes</label>
                    <input
                      className="input"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Internal placement notes…"
                    />
                  </div>
                </div>
              </div>

              <div className="modal-foot">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowAddModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingAdd}>
                  <Plus size={14} /> {savingAdd ? 'Saving…' : 'Save Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MASS IMPORT MODAL ==================== */}
      {showImportModal && (
        <div className="overlay">
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="kicker">
                  <FileSpreadsheet size={13} /> MASS IMPORT EMPLOYEES
                </p>
                <h3 style={{ margin: '4px 0 0', fontSize: 19, color: 'var(--ink)' }}>
                  Import Employees via CSV Upload or Bulk Paste
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowImportModal(false)}
              >
                <X size={17} />
              </button>
            </div>

            <div className="modal-body">
              <div className="tabs" role="tablist" aria-label="Import method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={importMode === 'csv'}
                  className={`tab-btn ${importMode === 'csv' ? 'active' : ''}`}
                  onClick={() => setImportMode('csv')}
                >
                  <FileSpreadsheet size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                  Upload CSV File
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={importMode === 'paste'}
                  className={`tab-btn ${importMode === 'paste' ? 'active' : ''}`}
                  onClick={() => setImportMode('paste')}
                >
                  <ClipboardPaste size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                  Bulk Paste (Sheets / Excel / CSV)
                </button>
              </div>

              {importErr && (
                <div className="banner banner-danger">
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{importErr}</span>
                </div>
              )}

              {importMode === 'csv' ? (
                <div
                  className={`dropzone-box ${dragActive ? 'is-drag' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) await loadCsvFile(f);
                  }}
                >
                  <div>
                    <strong style={{ display: 'block', marginBottom: 4, color: 'var(--ink)' }}>
                      Drop your Employees CSV here or choose a file
                    </strong>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', marginBottom: 8 }}>
                      Supports: Full_Name, Email, Domain, Role_Title, Skills, Credentials,
                      Experience_Years, Location, Availability, Hourly_Rate, Phone, LinkedIn_URL,
                      Resume_Text
                    </div>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) await loadCsvFile(f);
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={downloadSampleTemplate}
                  >
                    <Download size={13} /> Sample CSV Template
                  </button>
                </div>
              ) : (
                <div className="field">
                  <label>
                    Paste rows from Excel, Google Sheets (tab-separated), CSV, or an email-only list
                  </label>
                  <textarea
                    className="textarea mono"
                    style={{ minHeight: 150, fontSize: 12 }}
                    value={pasteText}
                    onChange={(e) => handlePasteTextChange(e.target.value)}
                    placeholder={`Full_Name\tEmail\tDomain\tRole_Title\tSkills\tResume_Text\nJane Doe\tjane@acesintelligence.xyz\tVoice & Speech AI\tSpeech QA Lead\tMOS/CMOS; Taglish\t5 yrs speech QA...\n\nOr paste one email per line:\njuan.delacruz@gmail.com\nMaria Santos <maria@acesintelligence.xyz>`}
                  />
                  <span className="hint">
                    Supports email-only lists (auto-derives profile name) or columns: Full_Name,
                    Email, Domain, Role_Title, Skills, Resume_Text.
                  </span>
                </div>
              )}

              {importHeaders.length > 0 && (
                <>
                  <div className="banner banner-ok">
                    <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div style={{ flex: 1 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 8,
                        }}
                      >
                        <span>
                          <strong>{importFilename || 'Parsed Table'}</strong> ·{' '}
                          {importPreview.validCount} valid employee row(s)
                          {importPreview.dupCount > 0 && (
                            <span style={{ color: 'var(--warn)', marginLeft: 8 }}>
                              ({importPreview.dupCount} existing email match)
                            </span>
                          )}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ minHeight: 24, padding: '2px 8px', fontSize: 11.5 }}
                          onClick={() => setShowColumnMapper((v) => !v)}
                        >
                          {showColumnMapper ? 'Hide Column Mapper' : 'Edit Column Mapping'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {showColumnMapper && (
                    <div className="card card-pad" style={{ background: 'var(--paper)' }}>
                      <p className="kicker" style={{ marginBottom: 10 }}>
                        COLUMN MAPPING
                      </p>
                      <div className="form-grid-3">
                        {(
                          [
                            ['full_name', 'Full Name *'],
                            ['email', 'Email'],
                            ['domain', 'Domain'],
                            ['role_title', 'Role / Title'],
                            ['skills', 'Skills'],
                            ['credentials', 'Credentials'],
                            ['experience_years', 'Years Exp'],
                            ['location', 'Location'],
                            ['availability', 'Availability'],
                            ['hourly_rate', 'Hourly Rate'],
                            ['phone', 'Phone'],
                            ['linkedin_url', 'LinkedIn URL'],
                            ['portfolio_url', 'Portfolio URL'],
                            ['resume_url', 'Resume URL'],
                            ['resume_text', 'Master Resume Text'],
                            ['notes', 'Notes'],
                          ] as const
                        ).map(([fieldKey, label]) => (
                          <div key={fieldKey} className="field">
                            <label>{label}</label>
                            <select
                              className="select"
                              value={colMap[fieldKey] ?? -1}
                              onChange={(e) =>
                                setColMap((prev) => ({
                                  ...prev,
                                  [fieldKey]: Number(e.target.value),
                                }))
                              }
                            >
                              <option value={-1}>— Ignore —</option>
                              {importHeaders.map((h, idx) => (
                                <option key={`${h}-${idx}`} value={idx}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Preview Table */}
                  <div className="card">
                    <div className="card-head" style={{ padding: '10px 14px' }}>
                      <strong style={{ fontSize: 13 }}>
                        Import Preview (first {importPreview.previewRows.length} of{' '}
                        {importPreview.validCount})
                      </strong>
                    </div>
                    <div className="table-wrap">
                      <table className="data-table" style={{ fontSize: 12 }}>
                        <thead>
                          <tr>
                            <th>Employee</th>
                            <th>Email</th>
                            <th>Domain</th>
                            <th>Skills</th>
                            <th>Resume</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {importPreview.previewRows.map((item, idx) => (
                            <tr key={`${item.row.full_name}-${idx}`}>
                              <td>
                                <strong>{item.row.full_name || '—'}</strong>
                                {item.row.role_title && (
                                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                    {item.row.role_title}
                                  </div>
                                )}
                              </td>
                              <td className="mono">{item.emailClean || '—'}</td>
                              <td>{item.row.domain || '—'}</td>
                              <td className="mono">{item.skillsCount}</td>
                              <td className="mono">
                                {countWords(item.row.resume_text || '')} w
                              </td>
                              <td>
                                {item.isDup ? (
                                  <span className="pill pill-warn" style={{ fontSize: 10 }}>
                                    Duplicate
                                  </span>
                                ) : (
                                  <span className="pill pill-ok" style={{ fontSize: 10 }}>
                                    Ready
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="field" style={{ maxWidth: 360 }}>
                    <label>Duplicate Email Handling</label>
                    <select
                      className="select"
                      value={dupStrategy}
                      onChange={(e) => setDupStrategy(e.target.value as 'skip' | 'merge')}
                    >
                      <option value="skip">Skip existing employees (recommended)</option>
                      <option value="merge">Merge &amp; update non-empty fields / skills</option>
                    </select>
                  </div>
                </>
              )}

              {importing && (
                <AcesLoader
                  variant="compact"
                  title={`Importing ${importPreview.validCount} employees…`}
                  estimatedMs={3500}
                />
              )}
            </div>

            <div className="modal-foot">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowImportModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={importing || importPreview.validCount === 0}
                onClick={handleConfirmMassImport}
              >
                <Upload size={14} />{' '}
                {importing
                  ? 'Importing…'
                  : `Import ${importPreview.validCount} Employee${importPreview.validCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
