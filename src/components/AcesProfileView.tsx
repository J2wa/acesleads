'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  FileText,
  FolderOpen,
  Pencil,
  Plus,
  Printer,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import AcesLoader from './AcesLoader';
import { formatShortDate } from '@/lib/constants';
import {
  downloadAcesDocumentPdf,
  openPrintableAcesDocument,
} from '@/lib/aces-doc-pdf';
import {
  ACES_DOC_TYPE_MAP,
  ACES_DOC_TYPES,
  ACES_KNOWLEDGE_CATEGORIES,
  ACES_KNOWLEDGE_CATEGORY_MAP,
} from '@/lib/gemini-aces-docs';
import type {
  AcesCompanyProfile,
  AcesDocType,
  AcesDocumentGenerationResult,
  AcesKnowledgeCategory,
  AcesKnowledgeEntry,
  AcesMissingFormField,
  Company,
  EmployeeRecord,
  PartnerRecord,
  SavedAcesDocument,
  TeamMember,
} from '@/lib/types';

interface AcesProfileViewProps {
  acesProfile: AcesCompanyProfile;
  currentUser: TeamMember;
  companies: Company[];
  partners: PartnerRecord[];
  employees: EmployeeRecord[];
  hasGeminiKey: boolean;
  onUpdateAcesProfile: (patch: Record<string, unknown>) => Promise<AcesCompanyProfile | void>;
  onRefreshWorkspace: () => Promise<void>;
  onToast: (msg: string, isError?: boolean) => void;
}

const STARTER_PROMPTS: Array<{
  label: string;
  docType: AcesDocType;
  prompt: string;
}> = [
  {
    label: 'Capability Statement',
    docType: 'capability_statement',
    prompt:
      'Generate a comprehensive ACES Intelligence Capability Statement covering our 4 flagship AI pillars, AI-pre-labeled + disagreement adjudication workflow (>98% IAA), <24h Manila overnight SLA, 50-Sample Proof Before Scale, and current specialist talent bench.',
  },
  {
    label: '50-Sample Pilot Proposal',
    docType: 'pilot_proposal',
    prompt:
      'Draft a concrete 3-business-day 50-Sample Proof Before Scale proposal and pricing schedule ready to send to an AI lab evaluating ACES as an external data & eval partner.',
  },
  {
    label: 'Vendor Security & RFP Packet',
    docType: 'rfp_questionnaire',
    prompt:
      'Prepare a formal vendor onboarding & security/compliance questionnaire response packet (covering legal entity, data privacy/security controls, NDA terms, SLA guarantees, and billing details). Flag any missing ACES corporate/compliance details via form.',
  },
  {
    label: 'Executive One-Pager',
    docType: 'company_one_pager',
    prompt:
      'Create a crisp 1-page ACES Intelligence executive overview tailored for startup founders, CTOs, and Heads of AI Evaluation.',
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

export default function AcesProfileView({
  acesProfile,
  currentUser,
  companies,
  partners,
  employees,
  hasGeminiKey,
  onUpdateAcesProfile,
  onRefreshWorkspace,
  onToast,
}: AcesProfileViewProps) {
  const kbFileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'studio' | 'knowledge' | 'saved'>('studio');

  // ---------- TAB 1: AI Document Studio ----------
  const [docType, setDocType] = useState<AcesDocType>('capability_statement');
  const [targetContextKey, setTargetContextKey] = useState('');
  const [includeBench, setIncludeBench] = useState(true);
  const [docPrompt, setDocPrompt] = useState(STARTER_PROMPTS[0].prompt);
  const [generatingDoc, setGeneratingDoc] = useState(false);
  const [docErr, setDocErr] = useState('');
  const [docResult, setDocResult] = useState<AcesDocumentGenerationResult | null>(null);
  const [editedMarkdown, setEditedMarkdown] = useState('');
  const [revisionPrompt, setRevisionPrompt] = useState('');
  const [savingDoc, setSavingDoc] = useState(false);
  const [docSavedFlag, setDocSavedFlag] = useState(false);

  // Dynamic AI Missing-Info Form state
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [formSaveFlags, setFormSaveFlags] = useState<Record<string, boolean>>({});
  const [formErr, setFormErr] = useState('');
  const [submittingForm, setSubmittingForm] = useState(false);

  // ---------- TAB 2: Profile & Knowledge Base ----------
  const [companyName, setCompanyName] = useState(acesProfile.company_name);
  const [legalEntityName, setLegalEntityName] = useState(acesProfile.legal_entity_name);
  const [tagline, setTagline] = useState(acesProfile.tagline);
  const [website, setWebsite] = useState(acesProfile.website);
  const [contactEmail, setContactEmail] = useState(acesProfile.contact_email);
  const [hqLocation, setHqLocation] = useState(acesProfile.hq_location);
  const [foundedYear, setFoundedYear] = useState(acesProfile.founded_year);
  const [founderLeadership, setFounderLeadership] = useState(acesProfile.founder_leadership);
  const [companyOverview, setCompanyOverview] = useState(acesProfile.company_overview);
  const [corePillars, setCorePillars] = useState(acesProfile.core_pillars);
  const [flagshipOffersSla, setFlagshipOffersSla] = useState(acesProfile.flagship_offers_sla);
  const [pricingCommercials, setPricingCommercials] = useState(
    acesProfile.pricing_and_commercials
  );
  const [securityCompliance, setSecurityCompliance] = useState(
    acesProfile.security_and_compliance
  );
  const [caseStudiesProof, setCaseStudiesProof] = useState(acesProfile.case_studies_and_proof);
  const [legalBillingDetails, setLegalBillingDetails] = useState(
    acesProfile.legal_and_billing_details
  );
  const [savingProfile, setSavingProfile] = useState(false);

  // Knowledge Base Add / Edit
  const [showAddKb, setShowAddKb] = useState(false);
  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState<AcesKnowledgeCategory>('capabilities');
  const [kbTags, setKbTags] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [kbSource, setKbSource] = useState<'manual' | 'uploaded_file'>('manual');
  const [kbFilename, setKbFilename] = useState('');
  const [extractingKbFile, setExtractingKbFile] = useState(false);
  const [savingKb, setSavingKb] = useState(false);
  const [kbErr, setKbErr] = useState('');
  const [kbSearch, setKbSearch] = useState('');
  const [kbCategoryFilter, setKbCategoryFilter] = useState('all');
  const [editingKbId, setEditingKbId] = useState<string | null>(null);
  const [editKbTitle, setEditKbTitle] = useState('');
  const [editKbCategory, setEditKbCategory] = useState<AcesKnowledgeCategory>('general');
  const [editKbContent, setEditKbContent] = useState('');

  const targetCompanyId = targetContextKey.startsWith('company:')
    ? targetContextKey.slice('company:'.length)
    : null;
  const targetPartnerId = targetContextKey.startsWith('partner:')
    ? targetContextKey.slice('partner:'.length)
    : null;
  const targetCompanyObj = useMemo(
    () => (targetCompanyId ? companies.find((c) => c.id === targetCompanyId) || null : null),
    [companies, targetCompanyId]
  );
  const targetPartnerObj = useMemo(
    () => (targetPartnerId ? partners.find((p) => p.id === targetPartnerId) || null : null),
    [partners, targetPartnerId]
  );

  const profileCompleteness = useMemo(() => {
    const coreFields = [
      acesProfile.company_name,
      acesProfile.legal_entity_name,
      acesProfile.website,
      acesProfile.contact_email,
      acesProfile.hq_location,
      acesProfile.founder_leadership,
      acesProfile.company_overview,
      acesProfile.core_pillars,
      acesProfile.flagship_offers_sla,
      acesProfile.pricing_and_commercials,
      acesProfile.security_and_compliance,
      acesProfile.case_studies_and_proof,
      acesProfile.legal_and_billing_details,
    ];
    const filled = coreFields.filter((f) => Boolean(f?.trim())).length;
    return Math.round((filled / coreFields.length) * 100);
  }, [acesProfile]);

  const filteredKb = useMemo(() => {
    const q = kbSearch.trim().toLowerCase();
    return (acesProfile.knowledge_entries || []).filter((entry) => {
      if (kbCategoryFilter !== 'all' && entry.category !== kbCategoryFilter) return false;
      if (q) {
        const hay = `${entry.title} ${entry.content} ${entry.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [acesProfile.knowledge_entries, kbSearch, kbCategoryFilter]);

  function initMissingFormState(result: AcesDocumentGenerationResult) {
    if (!result.missing_info_form) {
      setFormValues({});
      setFormSaveFlags({});
      setFormErr('');
      return;
    }
    const vals: Record<string, string> = {};
    const flags: Record<string, boolean> = {};
    for (const f of result.missing_info_form.fields) {
      vals[f.id] = '';
      flags[f.id] = f.save_to_profile_default;
    }
    setFormValues(vals);
    setFormSaveFlags(flags);
    setFormErr('');
  }

  async function callAcesDocumentApi(options: {
    promptOverride?: string;
    suppliedAnswers?: Array<{ id: string; label: string; answer: string }>;
    saveAnswersToProfile?: Array<{
      title: string;
      category: AcesKnowledgeCategory;
      content: string;
    }>;
    previousMarkdown?: string;
    forceGenerate?: boolean;
  }) {
    const promptToSend = (options.promptOverride ?? docPrompt).trim();
    if (!promptToSend) {
      setDocErr('Enter a prompt or describe the document you want Gemini to produce.');
      return;
    }

    const res = await fetch('/api/ai/aces-document', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: promptToSend,
        document_type: docType,
        target_company_id: targetCompanyId,
        target_partner_id: targetPartnerId,
        include_employee_bench: includeBench,
        supplied_form_answers: options.suppliedAnswers,
        save_answers_to_profile: options.saveAnswersToProfile,
        previous_document_markdown: options.previousMarkdown,
        force_generate: options.forceGenerate,
      }),
    });

    const json = (await res.json().catch(() => ({}))) as {
      result?: AcesDocumentGenerationResult;
      error?: string;
    };

    if (!res.ok || !json.result) {
      throw new Error(json.error || `Document generation failed (HTTP ${res.status}).`);
    }

    setDocResult(json.result);
    setEditedMarkdown(json.result.document_markdown || '');
    setDocSavedFlag(false);
    initMissingFormState(json.result);

    if (options.saveAnswersToProfile && options.saveAnswersToProfile.length > 0) {
      await onRefreshWorkspace();
    }

    if (json.result.missing_info_form) {
      onToast(
        `Gemini generated a Missing Details Form (${json.result.missing_info_form.fields.length} question(s)) so the final document has zero gaps.`
      );
    } else {
      onToast(`Generated "${json.result.document_title}" cleanly from ACES workspace data.`);
    }
  }

  async function handleGenerateDoc(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setDocErr('');
    setGeneratingDoc(true);
    try {
      await callAcesDocumentApi({});
    } catch (err) {
      setDocErr(err instanceof Error ? err.message : 'Failed to generate document.');
    } finally {
      setGeneratingDoc(false);
    }
  }

  async function handleReviseDoc() {
    if (!revisionPrompt.trim() || !editedMarkdown.trim()) return;
    setDocErr('');
    setGeneratingDoc(true);
    try {
      await callAcesDocumentApi({
        promptOverride: `${docPrompt.trim()}\n\nREVISION REQUEST: ${revisionPrompt.trim()}`,
        previousMarkdown: editedMarkdown,
        forceGenerate: true,
      });
      setRevisionPrompt('');
    } catch (err) {
      setDocErr(err instanceof Error ? err.message : 'Revision failed.');
    } finally {
      setGeneratingDoc(false);
    }
  }

  async function handleSubmitMissingInfoForm(e: React.FormEvent) {
    e.preventDefault();
    if (!docResult?.missing_info_form) return;
    setFormErr('');

    const fields = docResult.missing_info_form.fields;
    for (const f of fields) {
      if (f.required && !(formValues[f.id] || '').trim()) {
        setFormErr(`Please fill in required field: "${f.label}".`);
        return;
      }
    }

    const suppliedAnswers = fields
      .map((f) => ({
        id: f.id,
        label: f.label,
        answer: (formValues[f.id] || '').trim(),
      }))
      .filter((a) => Boolean(a.answer));

    if (suppliedAnswers.length === 0) {
      setFormErr('Fill in at least one detail, or click "Generate Best-Effort Draft Anyway".');
      return;
    }

    const saveAnswersToProfile = fields
      .filter((f) => formSaveFlags[f.id] && (formValues[f.id] || '').trim())
      .map((f) => ({
        title: f.label,
        category:
          f.suggested_category === 'project_specific' ? 'general' : f.suggested_category,
        content: (formValues[f.id] || '').trim(),
      }));

    setSubmittingForm(true);
    setDocErr('');
    try {
      await callAcesDocumentApi({
        suppliedAnswers,
        saveAnswersToProfile,
        previousMarkdown: editedMarkdown || docResult.document_markdown,
        forceGenerate: true,
      });
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : 'Failed to submit form details.');
    } finally {
      setSubmittingForm(false);
    }
  }

  async function handleForceGenerateDraft() {
    setDocErr('');
    setGeneratingDoc(true);
    try {
      await callAcesDocumentApi({
        previousMarkdown: editedMarkdown || docResult?.document_markdown,
        forceGenerate: true,
      });
    } catch (err) {
      setDocErr(err instanceof Error ? err.message : 'Could not generate draft.');
    } finally {
      setGeneratingDoc(false);
    }
  }

  async function handleSaveDocToLibrary() {
    if (!docResult || !editedMarkdown.trim()) return;
    setSavingDoc(true);
    try {
      const targetName =
        targetCompanyObj?.name || targetPartnerObj?.partner_name || '';
      await onUpdateAcesProfile({
        save_document: {
          title: docResult.document_title,
          document_type: docResult.document_type,
          prompt: docPrompt,
          company_id: targetCompanyId,
          company_name: targetName,
          executive_summary: docResult.executive_summary,
          document_markdown: editedMarkdown,
          sources_used: docResult.sources_used,
          model: docResult.model,
        },
      });
      setDocSavedFlag(true);
      onToast(`Saved "${docResult.document_title}" to ACES Document Library.`);
    } finally {
      setSavingDoc(false);
    }
  }

  async function handleSaveCoreProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await onUpdateAcesProfile({
        company_name: companyName.trim() || 'ACES Intelligence',
        legal_entity_name: legalEntityName.trim(),
        tagline: tagline.trim(),
        website: website.trim(),
        contact_email: contactEmail.trim(),
        hq_location: hqLocation.trim(),
        founded_year: foundedYear.trim(),
        founder_leadership: founderLeadership.trim(),
        company_overview: companyOverview,
        core_pillars: corePillars,
        flagship_offers_sla: flagshipOffersSla,
        pricing_and_commercials: pricingCommercials,
        security_and_compliance: securityCompliance,
        case_studies_and_proof: caseStudiesProof,
        legal_and_billing_details: legalBillingDetails,
      });
      onToast('Saved ACES Company Profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleKbFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setKbErr('');
    setExtractingKbFile(true);
    try {
      const lower = file.name.toLowerCase();
      const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
      const isText =
        file.type === 'text/plain' ||
        file.type === 'text/markdown' ||
        lower.endsWith('.txt') ||
        lower.endsWith('.md');

      if (!isPdf && !isText) {
        setKbErr('Upload a .pdf, .txt, or .md reference document.');
        return;
      }
      if (file.size > 7 * 1024 * 1024) {
        setKbErr('File exceeds 7 MB limit.');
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

      const res = await fetch('/api/ai/aces-extract-doc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        title?: string;
        category?: AcesKnowledgeCategory;
        content?: string;
        error?: string;
      };
      if (!res.ok || !json.content) {
        setKbErr(json.error || `Extraction failed (HTTP ${res.status}).`);
        return;
      }

      setKbTitle(json.title || file.name);
      setKbCategory(json.category || 'general');
      setKbContent(json.content);
      setKbSource('uploaded_file');
      setKbFilename(file.name);
      setShowAddKb(true);
      onToast(`Extracted ${countWords(json.content)} words from ${file.name}. Review & save to Knowledge Base.`);
    } catch (err) {
      setKbErr(err instanceof Error ? err.message : 'Could not read document.');
    } finally {
      setExtractingKbFile(false);
      e.target.value = '';
    }
  }

  async function handleAddKbEntry(e: React.FormEvent) {
    e.preventDefault();
    setKbErr('');
    if (!kbTitle.trim() || !kbContent.trim()) {
      setKbErr('Title and content are required.');
      return;
    }
    setSavingKb(true);
    try {
      await onUpdateAcesProfile({
        add_knowledge_entry: {
          title: kbTitle.trim(),
          category: kbCategory,
          content: kbContent.trim(),
          tags: kbTags
            .split(/[,;]+/)
            .map((t) => t.trim())
            .filter(Boolean),
          source: kbSource,
          filename: kbFilename || undefined,
        },
      });
      setKbTitle('');
      setKbTags('');
      setKbContent('');
      setKbSource('manual');
      setKbFilename('');
      setShowAddKb(false);
      onToast('Added info to ACES Knowledge Base.');
    } finally {
      setSavingKb(false);
    }
  }

  async function handleSaveEditedKb(entryId: string) {
    if (!editKbTitle.trim() || !editKbContent.trim()) return;
    await onUpdateAcesProfile({
      update_knowledge_entry: {
        id: entryId,
        title: editKbTitle.trim(),
        category: editKbCategory,
        content: editKbContent.trim(),
      },
    });
    setEditingKbId(null);
    onToast('Updated knowledge entry.');
  }

  function loadSavedDocIntoStudio(doc: SavedAcesDocument) {
    setDocType(doc.document_type);
    setDocPrompt(doc.prompt || `Review and update "${doc.title}"`);
    setTargetContextKey(doc.company_id ? `company:${doc.company_id}` : '');
    setDocResult({
      status: 'complete',
      document_title: doc.title,
      document_type: doc.document_type,
      executive_summary: doc.executive_summary,
      document_markdown: doc.document_markdown,
      sources_used: doc.sources_used,
      assumptions_or_notes: [],
      missing_info_form: null,
      model: doc.model,
    });
    setEditedMarkdown(doc.document_markdown);
    setDocSavedFlag(true);
    setActiveTab('studio');
  }

  function renderMissingFieldInput(field: AcesMissingFormField) {
    const val = formValues[field.id] ?? '';
    const updateVal = (next: string) =>
      setFormValues((prev) => ({ ...prev, [field.id]: next }));

    if (field.field_type === 'textarea') {
      return (
        <textarea
          className="textarea"
          style={{ minHeight: 74, background: '#fff' }}
          placeholder={field.placeholder || 'Enter details…'}
          value={val}
          onChange={(e) => updateVal(e.target.value)}
        />
      );
    }

    if (field.field_type === 'select' && field.options.length > 0) {
      return (
        <select
          className="select"
          style={{ background: '#fff' }}
          value={val}
          onChange={(e) => updateVal(e.target.value)}
        >
          <option value="">— Select an option —</option>
          {field.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (field.field_type === 'boolean') {
      return (
        <div className="chip-group">
          {['Yes', 'No', 'In Progress / Custom'].map((choice) => (
            <button
              key={choice}
              type="button"
              className={`chip-toggle ${val === choice ? 'selected' : ''}`}
              onClick={() => updateVal(choice)}
            >
              {choice}
            </button>
          ))}
        </div>
      );
    }

    return (
      <input
        className="input"
        style={{ background: '#fff' }}
        type={
          field.field_type === 'number'
            ? 'number'
            : field.field_type === 'date'
              ? 'date'
              : 'text'
        }
        placeholder={field.placeholder || 'Enter value…'}
        value={val}
        onChange={(e) => updateVal(e.target.value)}
      />
    );
  }

  const savedDocs = acesProfile.saved_documents || [];
  const targetNameForExport =
    targetCompanyObj?.name || targetPartnerObj?.partner_name || '';

  return (
    <div>
      {/* Page Header */}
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
            <span className="kicker-muted">OUR OWN COMPANY HUB /</span> ACES INTELLIGENCE PROFILE
          </p>
          <h2 style={{ margin: '6px 0 4px', fontSize: 26, letterSpacing: '-0.03em', color: 'var(--ink)' }}>
            ACES company knowledge &amp; <span className="serif">AI doc studio.</span>
          </h2>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>
            Maintain ACES Intelligence&apos;s official profile, SLAs, pricing &amp; compliance docs — and
            ask Gemini to produce proposals, capability statements, or RFP answers (with a smart
            missing-info form if details aren&apos;t saved yet).
          </p>
        </div>

        <div className="tabs" role="tablist" aria-label="ACES Company Profile sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'studio'}
            className={`tab-btn ${activeTab === 'studio' ? 'active' : ''}`}
            onClick={() => setActiveTab('studio')}
          >
            <Sparkles size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
            AI Document Studio
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'knowledge'}
            className={`tab-btn ${activeTab === 'knowledge' ? 'active' : ''}`}
            onClick={() => setActiveTab('knowledge')}
          >
            <BookOpen size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
            Profile &amp; Knowledge ({acesProfile.knowledge_entries.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'saved'}
            className={`tab-btn ${activeTab === 'saved' ? 'active' : ''}`}
            onClick={() => setActiveTab('saved')}
          >
            <FolderOpen size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
            Saved Docs ({savedDocs.length})
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="kpi-grid-4" style={{ marginBottom: 16 }}>
        <div className="kpi-card">
          <div className="kpi-label">Profile Completeness</div>
          <div
            className="kpi-value mono"
            style={{ color: profileCompleteness >= 75 ? 'var(--ok)' : 'var(--blue)' }}
          >
            {profileCompleteness}%
          </div>
          <div className="kpi-sub">Core ACES sections filled</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Knowledge Entries</div>
          <div className="kpi-value mono">{acesProfile.knowledge_entries.length}</div>
          <div className="kpi-sub">Manual, uploaded &amp; learned facts</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Live Talent Bench</div>
          <div className="kpi-value mono" style={{ color: 'var(--ok)' }}>
            {employees.length}
          </div>
          <div className="kpi-sub">
            {employees.filter((e) => e.availability === 'available').length} specialists available
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Saved Documents</div>
          <div className="kpi-value mono">{savedDocs.length}</div>
          <div className="kpi-sub">Ready for client export</div>
        </div>
      </section>

      {/* ==================== TAB 1: AI DOCUMENT STUDIO ==================== */}
      {activeTab === 'studio' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {!hasGeminiKey && (
            <div className="banner banner-warn">
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Gemini API Key Not Configured.</strong> Add your Gemini API key in{' '}
                <strong>Team &amp; Settings → Gemini AI</strong> to generate documents and missing-info
                forms from your ACES profile.
              </div>
            </div>
          )}

          <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <span className="kicker">GEMINI AI DOCUMENT GENERATOR</span>
                <h3 className="card-title" style={{ marginTop: 2 }}>
                  Ask for Any ACES Company Document, Proposal, or RFP Response
                </h3>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setActiveTab('knowledge')}
              >
                <Award size={13} /> Edit Profile / Add Info
              </button>
            </div>

            {/* Document Type Pills */}
            <div className="field">
              <label>Document Type</label>
              <div className="chip-group">
                {ACES_DOC_TYPES.map((dt) => (
                  <button
                    key={dt.id}
                    type="button"
                    className={`chip-toggle ${docType === dt.id ? 'selected' : ''}`}
                    title={dt.hint}
                    onClick={() => setDocType(dt.id)}
                  >
                    {dt.label}
                  </button>
                ))}
              </div>
              <span className="hint">
                {ACES_DOC_TYPES.find((dt) => dt.id === docType)?.hint}
              </span>
            </div>

            <form onSubmit={handleGenerateDoc} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-grid">
                <div className="field">
                  <label>Optional: Tailor for Specific CRM Company or Partner</label>
                  <select
                    className="select"
                    value={targetContextKey}
                    onChange={(e) => setTargetContextKey(e.target.value)}
                  >
                    <option value="">— General ACES Intelligence Document —</option>
                    {companies.length > 0 && (
                      <optgroup label="CRM Prospect Companies">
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

                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '9px 12px',
                      borderRadius: 'var(--r-sm)',
                      border: '1px solid var(--line)',
                      background: 'var(--paper)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={includeBench}
                      onChange={(e) => setIncludeBench(e.target.checked)}
                    />
                    Include anonymized live talent bench summary ({employees.length} specialists)
                  </label>
                </div>
              </div>

              {/* Quick Starter Prompts */}
              <div className="field">
                <label>Your Prompt / Document Request (or paste client RFP questions)</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
                  {STARTER_PROMPTS.map((sp) => (
                    <button
                      key={sp.label}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ fontSize: 11.5, minHeight: 28, padding: '4px 10px' }}
                      onClick={() => {
                        setDocType(sp.docType);
                        setDocPrompt(sp.prompt);
                      }}
                    >
                      + {sp.label}
                    </button>
                  ))}
                </div>
                <textarea
                  className="textarea"
                  style={{ minHeight: 115 }}
                  value={docPrompt}
                  onChange={(e) => setDocPrompt(e.target.value)}
                  placeholder="Describe the document you need or paste procurement/RFP questions…"
                />
              </div>

              {docErr && (
                <div className="banner banner-danger">
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{docErr}</span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!hasGeminiKey || generatingDoc || submittingForm}
                >
                  <Sparkles size={14} />{' '}
                  {generatingDoc ? 'Generating Document…' : 'Generate Document with Gemini'}
                </button>
              </div>
            </form>

            {(generatingDoc || submittingForm) && (
              <AcesLoader
                variant="compact"
                title={
                  submittingForm
                    ? 'Saving answers & completing document with Gemini…'
                    : 'Drafting document from ACES Intelligence profile & bench…'
                }
                estimatedMs={6500}
                steps={[
                  'Checking ACES profile, Knowledge Base & live bench…',
                  'Verifying facts and detecting any missing details…',
                  'Generating client-ready Markdown or follow-up form…',
                ]}
              />
            )}
          </section>

          {/* DYNAMIC AI MISSING-DETAILS FORM CARD */}
          {docResult?.missing_info_form && (
            <section className="ai-form-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <span className="kicker">
                    <ClipboardList size={13} /> MISSING INFORMATION FORM FROM GEMINI
                  </span>
                  <h3 style={{ margin: '6px 0 4px', fontSize: 18, color: 'var(--ink)' }}>
                    {docResult.missing_info_form.title}
                  </h3>
                  <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-2)' }}>
                    {docResult.missing_info_form.intro}
                  </p>
                </div>
                <span className="pill pill-warn mono">
                  {docResult.missing_info_form.fields.length} detail(s) needed
                </span>
              </div>

              {formErr && (
                <div className="banner banner-danger">
                  <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{formErr}</span>
                </div>
              )}

              <form onSubmit={handleSubmitMissingInfoForm} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {docResult.missing_info_form.fields.map((field) => (
                  <div key={field.id} className="ai-form-field-row">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <label style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink)' }}>
                        {field.label}
                        {field.required && (
                          <span style={{ color: 'var(--danger)', marginLeft: 4 }}>*</span>
                        )}
                      </label>
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 11.5,
                          color: 'var(--blue)',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(formSaveFlags[field.id])}
                          onChange={(e) =>
                            setFormSaveFlags((prev) => ({
                              ...prev,
                              [field.id]: e.target.checked,
                            }))
                          }
                        />
                        Save to ACES Profile Knowledge Base
                      </label>
                    </div>

                    {field.help_text && (
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{field.help_text}</div>
                    )}

                    {renderMissingFieldInput(field)}
                  </div>
                ))}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                    marginTop: 4,
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={submittingForm || generatingDoc}
                    onClick={handleForceGenerateDraft}
                  >
                    Skip &amp; Generate Best-Effort Draft Anyway
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={submittingForm || generatingDoc}
                  >
                    <Sparkles size={14} />{' '}
                    {submittingForm
                      ? 'Saving & Generating Final Document…'
                      : 'Submit Details & Generate Final Document'}
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* DOCUMENT OUTPUT / EDITOR WORKSPACE */}
          {docResult && (docResult.document_markdown || editedMarkdown) && (
            <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span
                      className={`pill ${
                        docResult.status === 'complete' ? 'pill-ok' : 'pill-warn'
                      }`}
                    >
                      {docResult.status === 'complete' ? (
                        <>
                          <CheckCircle2 size={11} /> Complete Document
                        </>
                      ) : (
                        'Partial Preview — Complete Form Above'
                      )}
                    </span>
                    <span className="pill pill-blue">
                      {ACES_DOC_TYPE_MAP[docResult.document_type] || docResult.document_type}
                    </span>
                    <span className="pill mono" style={{ fontSize: 11 }}>
                      {countWords(editedMarkdown)} words · {docResult.model}
                    </span>
                    {docSavedFlag && (
                      <span className="pill pill-ok" style={{ fontSize: 11 }}>
                        Saved to Library
                      </span>
                    )}
                  </div>
                  <h3 style={{ margin: '8px 0 4px', fontSize: 18, color: 'var(--ink)' }}>
                    {docResult.document_title}
                  </h3>
                  {docResult.executive_summary && (
                    <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                      {docResult.executive_summary}
                    </p>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={savingDoc}
                    onClick={handleSaveDocToLibrary}
                  >
                    <Save size={13} />{' '}
                    {savingDoc ? 'Saving…' : docSavedFlag ? 'Save Copy' : 'Save to Library'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      const fname = downloadAcesDocumentPdf({
                        title: docResult.document_title,
                        documentTypeLabel:
                          ACES_DOC_TYPE_MAP[docResult.document_type] || 'Document',
                        companyName: acesProfile.company_name,
                        targetCompanyName: targetNameForExport,
                        executiveSummary: docResult.executive_summary,
                        documentMarkdown: editedMarkdown,
                        generatedBy: currentUser.full_name,
                      });
                      onToast(`Downloaded ${fname}`);
                    }}
                  >
                    <Download size={13} /> Download PDF
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      openPrintableAcesDocument({
                        title: docResult.document_title,
                        documentTypeLabel:
                          ACES_DOC_TYPE_MAP[docResult.document_type] || 'Document',
                        companyName: acesProfile.company_name,
                        targetCompanyName: targetNameForExport,
                        executiveSummary: docResult.executive_summary,
                        documentMarkdown: editedMarkdown,
                        generatedBy: currentUser.full_name,
                      })
                    }
                  >
                    <Printer size={13} /> Print
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={async () => {
                      await navigator.clipboard.writeText(editedMarkdown);
                      onToast('Copied document Markdown to clipboard.');
                    }}
                  >
                    <Copy size={13} /> Copy
                  </button>
                </div>
              </div>

              {docResult.sources_used.length > 0 && (
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                    Sources Used:
                  </span>
                  {docResult.sources_used.map((src) => (
                    <span key={src} className="pill" style={{ fontSize: 11 }}>
                      {src}
                    </span>
                  ))}
                </div>
              )}

              {docResult.assumptions_or_notes.length > 0 && (
                <div className="banner" style={{ flexDirection: 'column', gap: 4 }}>
                  <strong style={{ fontSize: 12.5 }}>Notes &amp; Verification Callouts:</strong>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                    {docResult.assumptions_or_notes.map((n, idx) => (
                      <li key={idx}>{n}</li>
                    ))}
                  </ul>
                </div>
              )}

              <textarea
                className="textarea mono"
                style={{ minHeight: 340, fontSize: 12.5, lineHeight: 1.58 }}
                value={editedMarkdown}
                onChange={(e) => {
                  setEditedMarkdown(e.target.value);
                  setDocSavedFlag(false);
                }}
              />

              {/* Quick AI Revision Bar */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 220 }}
                  placeholder="Ask Gemini to revise this draft (e.g. 'Make the SLA section shorter and add a table of deliverables')…"
                  value={revisionPrompt}
                  onChange={(e) => setRevisionPrompt(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!hasGeminiKey || generatingDoc || !revisionPrompt.trim()}
                  onClick={handleReviseDoc}
                >
                  <Sparkles size={13} /> Revise Draft
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 2: PROFILE & KNOWLEDGE BASE ==================== */}
      {activeTab === 'knowledge' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Core Profile Form */}
          <form onSubmit={handleSaveCoreProfile} className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <span className="kicker">OFFICIAL ACES COMPANY PROFILE</span>
                <h3 className="card-title" style={{ marginTop: 2 }}>
                  Core Company Identity, Pillars, Pricing, Security &amp; Legal Info
                </h3>
              </div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingProfile}>
                <Save size={13} /> {savingProfile ? 'Saving…' : 'Save ACES Profile'}
              </button>
            </div>

            <div className="form-grid">
              <div className="field">
                <label>Brand / Company Name</label>
                <input
                  className="input"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Legal Entity Name</label>
                <input
                  className="input"
                  value={legalEntityName}
                  onChange={(e) => setLegalEntityName(e.target.value)}
                  placeholder="e.g. ACES Intelligence Inc. (leave blank if pending)"
                />
              </div>
              <div className="field col-span-2">
                <label>Tagline / Positioning Line</label>
                <input
                  className="input"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Website</label>
                <input
                  className="input"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Official Contact Email</label>
                <input
                  className="input"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label>HQ Location &amp; Delivery Coverage</label>
                <input
                  className="input"
                  value={hqLocation}
                  onChange={(e) => setHqLocation(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Founded Year</label>
                <input
                  className="input"
                  value={foundedYear}
                  onChange={(e) => setFoundedYear(e.target.value)}
                  placeholder="e.g. 2024"
                />
              </div>
              <div className="field col-span-2">
                <label>Founder &amp; Leadership</label>
                <input
                  className="input"
                  value={founderLeadership}
                  onChange={(e) => setFounderLeadership(e.target.value)}
                />
              </div>
              <div className="field col-span-2">
                <label>Company Overview</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 90 }}
                  value={companyOverview}
                  onChange={(e) => setCompanyOverview(e.target.value)}
                />
              </div>
              <div className="field col-span-2">
                <label>Core Service Pillars (4 Flagship AI Pillars)</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 115 }}
                  value={corePillars}
                  onChange={(e) => setCorePillars(e.target.value)}
                />
              </div>
              <div className="field col-span-2">
                <label>Flagship Offers &amp; SLAs</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 95 }}
                  value={flagshipOffersSla}
                  onChange={(e) => setFlagshipOffersSla(e.target.value)}
                />
              </div>
              <div className="field col-span-2">
                <label>Pricing &amp; Commercial Terms</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 80 }}
                  value={pricingCommercials}
                  onChange={(e) => setPricingCommercials(e.target.value)}
                  placeholder="e.g. 50-Sample Proof pricing, Managed Retainer tiers, Dedicated Specialist Pod rates, Net-15/Net-30 terms…"
                />
              </div>
              <div className="field col-span-2">
                <label>Security, Data Privacy &amp; Compliance Posture</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 80 }}
                  value={securityCompliance}
                  onChange={(e) => setSecurityCompliance(e.target.value)}
                  placeholder="e.g. NDA policy, zero training on client data, RBAC/VPN controls, HIPAA/GDPR handling, SOC 2 roadmap…"
                />
              </div>
              <div className="field col-span-2">
                <label>Case Studies, Benchmarks &amp; Proof Points</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 80 }}
                  value={caseStudiesProof}
                  onChange={(e) => setCaseStudiesProof(e.target.value)}
                  placeholder="e.g. Verified IAA metrics, anonymized client case studies, domain outcomes…"
                />
              </div>
              <div className="field col-span-2">
                <label>Legal, Registration, Tax &amp; Billing Details</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 75 }}
                  value={legalBillingDetails}
                  onChange={(e) => setLegalBillingDetails(e.target.value)}
                  placeholder="e.g. Registration number, TIN, invoicing entity, wire/ACH instructions, insurance coverage…"
                />
              </div>
            </div>
          </form>

          {/* Knowledge Base Entries Section */}
          <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <span className="kicker">ACES CUSTOM KNOWLEDGE BASE</span>
                <h3 className="card-title" style={{ marginTop: 2 }}>
                  Saved Documents, SOPs, Policies &amp; Learned Facts ({acesProfile.knowledge_entries.length})
                </h3>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  ref={kbFileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                  style={{ display: 'none' }}
                  onChange={handleKbFileUpload}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={extractingKbFile}
                  onClick={() => kbFileInputRef.current?.click()}
                >
                  <Upload size={13} />{' '}
                  {extractingKbFile ? 'Extracting…' : 'Upload Doc (.pdf / .txt / .md)'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setShowAddKb((v) => !v)}
                >
                  <Plus size={13} /> {showAddKb ? 'Close Form' : 'Add Custom Info'}
                </button>
              </div>
            </div>

            {extractingKbFile && (
              <AcesLoader
                variant="compact"
                title="Extracting reference document with Gemini…"
                estimatedMs={3500}
              />
            )}

            {kbErr && (
              <div className="banner banner-danger">
                <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{kbErr}</span>
              </div>
            )}

            {showAddKb && (
              <form
                onSubmit={handleAddKbEntry}
                className="card card-pad"
                style={{ background: 'var(--paper)', display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <div className="form-grid">
                  <div className="field">
                    <label>Title *</label>
                    <input
                      className="input"
                      required
                      value={kbTitle}
                      onChange={(e) => setKbTitle(e.target.value)}
                      placeholder="e.g. HIPAA & Clinical Data Handling Policy"
                    />
                  </div>
                  <div className="field">
                    <label>Category</label>
                    <select
                      className="select"
                      value={kbCategory}
                      onChange={(e) => setKbCategory(e.target.value as AcesKnowledgeCategory)}
                    >
                      {ACES_KNOWLEDGE_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field col-span-2">
                    <label>Tags (comma-separated)</label>
                    <input
                      className="input"
                      value={kbTags}
                      onChange={(e) => setKbTags(e.target.value)}
                      placeholder="security, nda, clinical, pricing"
                    />
                  </div>
                  <div className="field col-span-2">
                    <label>Content *</label>
                    <textarea
                      className="textarea"
                      style={{ minHeight: 140 }}
                      required
                      value={kbContent}
                      onChange={(e) => setKbContent(e.target.value)}
                      placeholder="Paste policy details, pricing sheet, FAQ answer, or case study…"
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowAddKb(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={savingKb}>
                    <Save size={13} /> {savingKb ? 'Saving…' : 'Save to Knowledge Base'}
                  </button>
                </div>
              </form>
            )}

            <div className="filter-bar" style={{ marginBottom: 4 }}>
              <div className="search-input-wrap">
                <Search size={15} />
                <input
                  className="input"
                  placeholder="Search knowledge entries…"
                  value={kbSearch}
                  onChange={(e) => setKbSearch(e.target.value)}
                />
              </div>
              <select
                className="select"
                value={kbCategoryFilter}
                onChange={(e) => setKbCategoryFilter(e.target.value)}
              >
                <option value="all">All Categories</option>
                {ACES_KNOWLEDGE_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {filteredKb.length === 0 ? (
              <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                No matching knowledge entries found.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {filteredKb.map((entry: AcesKnowledgeEntry) => {
                  const isEditing = editingKbId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      style={{
                        padding: '13px 15px',
                        borderRadius: 'var(--r-sm)',
                        border: '1px solid var(--line)',
                        background: '#fff',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span className="pill pill-blue" style={{ fontSize: 11 }}>
                            {ACES_KNOWLEDGE_CATEGORY_MAP[entry.category] || entry.category}
                          </span>
                          <span
                            className={`pill ${entry.source === 'ai_form_answer' ? 'pill-ok' : ''}`}
                            style={{ fontSize: 10.5 }}
                          >
                            {entry.source === 'ai_form_answer'
                              ? 'Learned from AI Form'
                              : entry.source === 'uploaded_file'
                                ? `Uploaded: ${entry.filename || 'Doc'}`
                                : 'Manual'}
                          </span>
                          <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                            {formatShortDate(entry.updated_at)}
                          </span>
                        </div>

                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              if (isEditing) {
                                setEditingKbId(null);
                              } else {
                                setEditingKbId(entry.id);
                                setEditKbTitle(entry.title);
                                setEditKbCategory(entry.category);
                                setEditKbContent(entry.content);
                              }
                            }}
                          >
                            {isEditing ? <X size={13} /> : <Pencil size={13} />}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ color: 'var(--danger)' }}
                            onClick={async () => {
                              if (window.confirm(`Delete knowledge entry "${entry.title}"?`)) {
                                await onUpdateAcesProfile({ delete_knowledge_entry_id: entry.id });
                                onToast('Knowledge entry deleted.');
                              }
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div className="form-grid">
                            <input
                              className="input"
                              value={editKbTitle}
                              onChange={(e) => setEditKbTitle(e.target.value)}
                            />
                            <select
                              className="select"
                              value={editKbCategory}
                              onChange={(e) =>
                                setEditKbCategory(e.target.value as AcesKnowledgeCategory)
                              }
                            >
                              {ACES_KNOWLEDGE_CATEGORIES.map((cat) => (
                                <option key={cat.id} value={cat.id}>
                                  {cat.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <textarea
                            className="textarea"
                            style={{ minHeight: 90 }}
                            value={editKbContent}
                            onChange={(e) => setEditKbContent(e.target.value)}
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleSaveEditedKb(entry.id)}
                            >
                              Save Changes
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <strong style={{ fontSize: 14, color: 'var(--ink)' }}>{entry.title}</strong>
                          <div
                            style={{
                              fontSize: 13,
                              color: 'var(--ink-2)',
                              whiteSpace: 'pre-wrap',
                              lineHeight: 1.5,
                            }}
                          >
                            {entry.content}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 3: SAVED DOCUMENTS LIBRARY ==================== */}
      {activeTab === 'saved' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {savedDocs.length === 0 ? (
            <section className="card card-pad" style={{ textAlign: 'center', padding: 36 }}>
              <FileText size={26} style={{ color: 'var(--blue)', marginBottom: 8 }} />
              <h3 style={{ margin: '0 0 6px', fontSize: 17, color: 'var(--ink)' }}>
                No saved ACES documents yet
              </h3>
              <p style={{ margin: '0 0 14px', fontSize: 13.5, color: 'var(--muted)' }}>
                Generate a capability statement, pilot proposal, or RFP response in AI Document
                Studio and click Save to Library.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setActiveTab('studio')}
              >
                <Sparkles size={13} /> Open AI Document Studio
              </button>
            </section>
          ) : (
            savedDocs.map((doc) => (
              <section
                key={doc.id}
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
                      <span className="pill pill-blue">
                        {ACES_DOC_TYPE_MAP[doc.document_type] || doc.document_type}
                      </span>
                      {doc.company_name && (
                        <span className="pill pill-ok">{doc.company_name}</span>
                      )}
                      <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {formatShortDate(doc.updated_at)} · {countWords(doc.document_markdown)} words ·{' '}
                        {doc.model}
                      </span>
                    </div>
                    <h4 style={{ margin: '6px 0 3px', fontSize: 15.5, color: 'var(--ink)' }}>
                      {doc.title}
                    </h4>
                    {doc.executive_summary && (
                      <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                        {doc.executive_summary}
                      </p>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => loadSavedDocIntoStudio(doc)}
                    >
                      Open in Studio
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        const fname = downloadAcesDocumentPdf({
                          title: doc.title,
                          documentTypeLabel:
                            ACES_DOC_TYPE_MAP[doc.document_type] || 'Document',
                          companyName: acesProfile.company_name,
                          targetCompanyName: doc.company_name,
                          executiveSummary: doc.executive_summary,
                          documentMarkdown: doc.document_markdown,
                          generatedBy: doc.created_by_name,
                        });
                        onToast(`Downloaded ${fname}`);
                      }}
                    >
                      <Download size={13} /> PDF
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() =>
                        openPrintableAcesDocument({
                          title: doc.title,
                          documentTypeLabel:
                            ACES_DOC_TYPE_MAP[doc.document_type] || 'Document',
                          companyName: acesProfile.company_name,
                          targetCompanyName: doc.company_name,
                          executiveSummary: doc.executive_summary,
                          documentMarkdown: doc.document_markdown,
                          generatedBy: doc.created_by_name,
                        })
                      }
                    >
                      <Printer size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={async () => {
                        await navigator.clipboard.writeText(doc.document_markdown);
                        onToast('Copied saved document to clipboard.');
                      }}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--danger)' }}
                      onClick={async () => {
                        if (window.confirm(`Delete saved document "${doc.title}"?`)) {
                          await onUpdateAcesProfile({ delete_document_id: doc.id });
                          onToast('Deleted saved document.');
                        }
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
