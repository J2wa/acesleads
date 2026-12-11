'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  PanelRightClose,
  PanelRightOpen,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { getBatchResumeContent } from '@/lib/batch-prompt-utils';
import { formatShortDate } from '@/lib/constants';
import {
  RESUME_DESIGN_TEMPLATES,
  RESUME_EXPERIENCE_VARIANTS,
} from '@/lib/project-resume-engine';
import { openPrintableResume } from '@/lib/resume-pdf';
import type {
  ProjectResumeRecord,
  ResumeDesignTemplate,
  ResumeFreshnessStatus,
} from '@/lib/types';

interface ResumePdfPreviewClientProps {
  resume: ProjectResumeRecord;
  versions: ProjectResumeRecord[];
  freshness: ResumeFreshnessStatus;
  canManage: boolean;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    if (match[1] !== undefined) {
      parts.push(<strong key={`b-${keyIdx++}`}>{match[1]}</strong>);
    } else if (match[2] !== undefined) {
      parts.push(
        <code key={`c-${keyIdx++}`} className="mono">
          {match[2]}
        </code>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : [text];
}

function SheetMarkdownRenderer({ markdown }: { markdown: string }) {
  const blocks = useMemo(() => {
    const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
    const elements: React.ReactNode[] = [];
    let bulletBuffer: string[] = [];
    let elKey = 0;

    const flushBullets = () => {
      if (bulletBuffer.length === 0) return;
      const items = [...bulletBuffer];
      bulletBuffer = [];
      elements.push(
        <ul key={`ul-${elKey++}`} className="pdf-sheet-list">
          {items.map((item, idx) => (
            <li key={`li-${idx}`}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
    };

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        flushBullets();
        continue;
      }
      if (line.startsWith('## ')) {
        flushBullets();
        elements.push(
          <h2 key={`h2-${elKey++}`} className="pdf-sheet-h2">
            {renderInlineMarkdown(line.slice(3))}
          </h2>
        );
      } else if (line.startsWith('### ')) {
        flushBullets();
        elements.push(
          <h3 key={`h3-${elKey++}`} className="pdf-sheet-h3">
            {renderInlineMarkdown(line.slice(4))}
          </h3>
        );
      } else if (line.startsWith('# ')) {
        flushBullets();
        elements.push(
          <div key={`h1-${elKey++}`} className="pdf-sheet-doc-title">
            {renderInlineMarkdown(line.slice(2))}
          </div>
        );
      } else if (/^[-*•]\s+/.test(line)) {
        bulletBuffer.push(line.replace(/^[-*•]\s+/, ''));
      } else if (/^\d+\.\s+/.test(line)) {
        bulletBuffer.push(line.replace(/^\d+\.\s+/, ''));
      } else {
        flushBullets();
        elements.push(
          <p key={`p-${elKey++}`} className="pdf-sheet-p">
            {renderInlineMarkdown(line)}
          </p>
        );
      }
    }
    flushBullets();
    return elements;
  }, [markdown]);

  return <>{blocks}</>;
}

export default function ResumePdfPreviewClient({
  resume,
  versions,
  freshness,
  canManage,
}: ResumePdfPreviewClientProps) {
  const router = useRouter();
  const [selectedTemplate, setSelectedTemplate] = useState<ResumeDesignTemplate>(
    resume.design_template || 'cobalt_executive'
  );
  const [viewMode, setViewMode] = useState<'pdf' | 'sheet'>('pdf');
  const [showDetails, setShowDetails] = useState(true);

  const inlinePdfUrl = `/api/project-resumes/${resume.id}/pdf?inline=1&template=${encodeURIComponent(
    selectedTemplate
  )}`;
  const downloadPdfUrl = `/api/project-resumes/${resume.id}/pdf?template=${encodeURIComponent(
    selectedTemplate
  )}`;

  const contactEntries = useMemo(
    () =>
      Object.entries(resume.visible_contact || {}).filter(([, v]) =>
        Boolean(v && String(v).trim())
      ),
    [resume.visible_contact]
  );

  const contactSummaryLine = useMemo(
    () => contactEntries.map(([, val]) => String(val)).join('  ·  '),
    [contactEntries]
  );

  const savedThemeLabel =
    RESUME_DESIGN_TEMPLATES.find((t) => t.id === resume.design_template)?.label ||
    resume.design_template;
  const activeVariantLabel =
    RESUME_EXPERIENCE_VARIANTS.find((v) => v.id === resume.experience_variant)?.label ||
    resume.experience_variant;

  const resumeContent = getBatchResumeContent(resume);

  const isPreviewingDifferentTheme = selectedTemplate !== resume.design_template;

  return (
    <div className="pdf-preview-shell">
      <header className="pdf-preview-topbar">
        <div className="pdf-preview-title-group">
          <Link href="/" className="btn btn-secondary btn-sm">
            <ArrowLeft size={14} /> Workspace
          </Link>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 15, color: 'var(--ink)' }}>
                {resume.preferred_resume_name || resume.employee_name}
              </strong>
              <span className="pill pill-blue">{resume.project_name}</span>
              <span className="pill mono">v{resume.version}</span>
              {freshness.needs_regeneration ? (
                <span className="pill pill-warn">
                  <AlertTriangle size={11} /> Needs Regeneration
                </span>
              ) : (
                <span className="pill pill-ok">
                  <CheckCircle2 size={11} /> Up to Date
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
              <span className="mono">{resume.filename}</span> · {resume.target_role_label}
            </div>
          </div>
        </div>

        <div className="pdf-preview-actions">
          {versions.length > 1 && (
            <select
              className="select"
              style={{ fontSize: 12 }}
              aria-label="Switch resume version"
              value={resume.id}
              onChange={(e) => {
                router.push(`/project-resumes/${e.target.value}/preview`);
              }}
            >
              {versions.map((ver) => (
                <option key={ver.id} value={ver.id}>
                  Version {ver.version} ({formatShortDate(ver.generated_at)})
                </option>
              ))}
            </select>
          )}

          <select
            className="select"
            style={{ fontSize: 12 }}
            aria-label="Preview PDF design theme"
            value={selectedTemplate}
            onChange={(e) => setSelectedTemplate(e.target.value as ResumeDesignTemplate)}
          >
            {RESUME_DESIGN_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                Theme: {tpl.label}
                {tpl.id === resume.design_template ? ' (Saved)' : ''}
              </option>
            ))}
          </select>

          <div className="seg" role="group" aria-label="Preview display mode">
            <button
              type="button"
              className={`seg-btn ${viewMode === 'pdf' ? 'active' : ''}`}
              onClick={() => setViewMode('pdf')}
            >
              <FileText size={13} /> PDF Document
            </button>
            <button
              type="button"
              className={`seg-btn ${viewMode === 'sheet' ? 'active' : ''}`}
              onClick={() => setViewMode('sheet')}
            >
              <Eye size={13} /> Formatted Sheet
            </button>
          </div>

          <a
            className="btn btn-secondary btn-sm"
            href={inlinePdfUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={13} /> Raw PDF
          </a>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              openPrintableResume({
                fullName: resume.preferred_resume_name || resume.employee_name,
                ...resumeContent,
                targetRoleLabel: resume.target_role_label,
                email: resume.visible_contact?.email,
                phone: resume.visible_contact?.phone,
                location: resume.visible_contact?.location,
                linkedinUrl: resume.visible_contact?.linkedin_url,
                portfolioUrl: resume.visible_contact?.portfolio_url,
                projectLabel: resume.project_name,
                designTemplate: selectedTemplate,
                customFilename: resume.filename,
                compactOnePage: resume.one_page_strict,
              })
            }
          >
            <Printer size={13} /> Print
          </button>

          <a
            className="btn btn-primary btn-sm"
            href={downloadPdfUrl}
            download={resume.filename}
          >
            <Download size={13} /> Download PDF
          </a>

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowDetails((prev) => !prev)}
            title={showDetails ? 'Hide audit sidebar' : 'Show audit sidebar'}
          >
            {showDetails ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            Details
          </button>
        </div>
      </header>

      <div className={`pdf-preview-body ${showDetails ? 'with-sidebar' : 'full-width'}`}>
        <section className="pdf-preview-stage">
          {isPreviewingDifferentTheme && (
            <div className="banner banner-info" style={{ padding: '8px 12px', fontSize: 12 }}>
              <span>
                Previewing <strong>{RESUME_DESIGN_TEMPLATES.find((t) => t.id === selectedTemplate)?.label}</strong> theme live. The saved record remains{' '}
                <strong>{savedThemeLabel}</strong>, and downloading from this toolbar uses the theme currently selected above.
              </span>
            </div>
          )}

          {viewMode === 'pdf' ? (
            <>
              <iframe
                key={inlinePdfUrl}
                src={inlinePdfUrl}
                title={`PDF preview for ${resume.filename}`}
                className="pdf-preview-frame"
              />
              <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <span>
                  Viewing live binary PDF rendered via{' '}
                  <span className="mono">/api/project-resumes/{resume.id}/pdf?inline=1</span>
                </span>
                <span>
                  If your browser blocks inline PDF viewing, switch to{' '}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '1px 6px', fontSize: 12 }}
                    onClick={() => setViewMode('sheet')}
                  >
                    Formatted Sheet
                  </button>{' '}
                  or click <strong>Raw PDF</strong>.
                </span>
              </div>
            </>
          ) : (
            <article className={`pdf-preview-sheet theme-${selectedTemplate}`}>
              <div className={`pdf-sheet-banner theme-${selectedTemplate}`}>
                <h1>{resume.preferred_resume_name || resume.employee_name}</h1>
                {resumeContent.headline && <div className="pdf-sheet-headline">{resumeContent.headline}</div>}
                {resume.target_role_label && (
                  <div className="pdf-sheet-target-role">{resume.target_role_label}</div>
                )}
                {contactSummaryLine && <div className="pdf-sheet-contact">{contactSummaryLine}</div>}
              </div>
              <div className="pdf-sheet-content">
                <SheetMarkdownRenderer markdown={resumeContent.resumeMarkdown} />
              </div>
            </article>
          )}
        </section>

        {showDetails && (
          <aside className="pdf-preview-sidebar">
            {freshness.needs_regeneration && (
              <div className="banner banner-warn" style={{ padding: '10px 12px', fontSize: 12 }}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Update Detected:</strong> {freshness.reasons.join(' ')}
                </div>
              </div>
            )}

            <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="kicker">EXPORT METADATA</span>
                <span className={`pill ${resume.match_type === 'direct' ? 'pill-ok' : 'pill-warn'}`}>
                  {resume.match_type === 'direct' ? 'Direct Match' : 'Transferable'} ·{' '}
                  {resume.match_score}%
                </span>
              </div>

              <div className="pdf-meta-row">
                <span>Role Labeling</span>
                <strong>{resume.target_role_label}</strong>
              </div>
              <div className="pdf-meta-row">
                <span>Output File</span>
                <span className="mono">{resume.filename}</span>
              </div>
              <div className="pdf-meta-row">
                <span>Saved Design / Variant</span>
                <span>
                  {savedThemeLabel} · {activeVariantLabel}
                </span>
              </div>
              <div className="pdf-meta-row">
                <span>Generated</span>
                <span>
                  {formatShortDate(resume.generated_at)}
                  {resume.generated_by_name ? ` by ${resume.generated_by_name}` : ''}
                </span>
              </div>
              <div className="pdf-meta-row">
                <span>Access Scope</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <ShieldCheck size={12} /> {canManage ? 'Admin / Manager View' : 'Employee Self-View'}
                </span>
              </div>
            </div>

            <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="kicker">EXPORTED CONTACT VISIBILITY</span>
              {contactEntries.length === 0 ? (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>
                  No contact details exposed on this PDF export.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                  {contactEntries.map(([field, value]) => (
                    <div key={field} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ color: 'var(--muted)', textTransform: 'capitalize' }}>
                        {field.replace('_url', '')}
                      </span>
                      <span className="mono" style={{ textAlign: 'right', wordBreak: 'break-all' }}>
                        {String(value)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {(resume.highlighted_skills.length > 0 ||
              resume.highlighted_tools.length > 0 ||
              resume.highlighted_languages.length > 0) && (
              <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span className="kicker">CONFIRMED CREDENTIALS ON PDF</span>
                {resume.highlighted_skills.length > 0 && (
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 4 }}>Skills</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {resume.highlighted_skills.map((skill) => (
                        <span key={skill} className="pill pill-muted">
                          {skill}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {resume.highlighted_tools.length > 0 && (
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 4 }}>Tools</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {resume.highlighted_tools.map((tool) => (
                        <span key={tool} className="pill pill-blue">
                          {tool}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {resume.highlighted_languages.length > 0 && (
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 4 }}>Languages</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {resume.highlighted_languages.map((lang) => (
                        <span key={lang} className="pill pill-ok">
                          {lang}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {resume.missing_details && resume.missing_details.length > 0 && (
              <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="kicker" style={{ color: 'var(--warn)' }}>
                  OMITTED MISSING REQUIREMENTS ({resume.missing_details.length})
                </span>
                <p style={{ margin: 0, fontSize: 11.5, color: 'var(--muted)' }}>
                  Flagged during project matching and excluded from the exported PDF so unconfirmed
                  qualifications are never claimed.
                </p>
                {resume.missing_details.map((item, idx) => (
                  <div
                    key={`${item.category}-${idx}`}
                    style={{
                      padding: '6px 8px',
                      borderRadius: 8,
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                      fontSize: 11.5,
                    }}
                  >
                    <strong>{item.item}</strong>
                    <div style={{ color: 'var(--muted)', marginTop: 2 }}>{item.note}</div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
