'use client';

import { useRef, useState } from 'react';
import { Archive, Download, Eye, FileText } from 'lucide-react';
import { RESUME_DESIGN_TEMPLATES } from '@/lib/project-resume-engine';
import { parseResumeMarkdown } from '@/lib/resume-markdown';
import {
  buildResumePdfBytes,
  downloadResumePdf,
  openPdfPreviewTab,
} from '@/lib/resume-pdf';
import type { ResumeDesignTemplate } from '@/lib/types';
import { buildZipBytes } from '@/lib/zip-builder';

export default function ResumeMarkdownImport() {
  const [markdown, setMarkdown] = useState('');
  const [result, setResult] = useState<ReturnType<typeof parseResumeMarkdown> | null>(null);
  const [message, setMessage] = useState('');
  const [randomizeDesign, setRandomizeDesign] = useState(true);
  const [design, setDesign] = useState<ResumeDesignTemplate>('cobalt_executive');
  const [designOrder, setDesignOrder] = useState<ResumeDesignTemplate[]>([]);
  const inputRevision = useRef(0);

  const resumes = (result?.resumes || []).map((resume, index) => ({
    ...resume,
    designTemplate: randomizeDesign ? designOrder[index % designOrder.length] : design,
  }));

  function replaceInput(text: string) {
    inputRevision.current++;
    setMarkdown(text);
    setResult(null);
    setMessage('');
  }

  async function readFile(file: File) {
    const revision = ++inputRevision.current;
    setMessage('');
    try {
      const text = await file.text();
      if (revision === inputRevision.current) replaceInput(text);
    } catch {
      if (revision === inputRevision.current) setMessage(`Could not read ${file.name}.`);
    }
  }

  function arrangeResumes() {
    const parsed = parseResumeMarkdown(markdown);
    setResult(parsed);
    setMessage(parsed.resumes.length || parsed.errors.length ? '' : 'No resumes were found in this Markdown.');
    const order = RESUME_DESIGN_TEMPLATES.map(({ id }) => id);
    for (let index = order.length - 1; index > 0; index--) {
      const otherIndex = Math.floor(Math.random() * (index + 1));
      [order[index], order[otherIndex]] = [order[otherIndex], order[index]];
    }
    setDesignOrder(order);
  }

  function downloadZip() {
    const entries = resumes.map((resume) => ({
      name: resume.customFilename || 'Resume.pdf',
      data: buildResumePdfBytes(resume),
    }));
    const bytes = buildZipBytes(entries);
    const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Markdown-Resumes.zip';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return (
    <>
      <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>
        Paste the result of Copy All (.md) or upload the Markdown export. ACES Leads formats your text as PDFs in this browser without AI.
      </p>
      <div className="field" style={{ margin: 0 }}>
        <label className="label" htmlFor="resume-markdown-file">Markdown file</label>
        <input
          id="resume-markdown-file"
          className="input"
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void readFile(file);
          }}
        />
      </div>
      <div className="field" style={{ margin: 0 }}>
        <label className="label" htmlFor="resume-markdown-text">Resume Markdown</label>
        <textarea
          id="resume-markdown-text"
          className="textarea mono"
          style={{ minHeight: 170 }}
          value={markdown}
          onChange={(event) => replaceInput(event.target.value)}
        />
      </div>
      <div className="grid-2" style={{ gap: 12, alignItems: 'end' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, minHeight: 36 }}>
          <input type="checkbox" checked={randomizeDesign} onChange={(event) => setRandomizeDesign(event.target.checked)} />
          Randomize PDF designs ({RESUME_DESIGN_TEMPLATES.length} available)
        </label>
        <div className="field" style={{ margin: 0 }}>
          <label className="label" htmlFor="resume-markdown-design">Design template</label>
          <select
            id="resume-markdown-design"
            className="select"
            value={design}
            disabled={randomizeDesign}
            onChange={(event) => setDesign(event.target.value as ResumeDesignTemplate)}
          >
            {RESUME_DESIGN_TEMPLATES.map((template) => (
              <option key={template.id} value={template.id}>{template.label}</option>
            ))}
          </select>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary" disabled={!markdown.trim()} onClick={arrangeResumes}>
          <FileText size={14} /> Arrange resumes
        </button>
        {resumes.length > 1 && (
          <button type="button" className="btn btn-secondary" onClick={downloadZip}>
            <Archive size={14} /> Download ZIP ({resumes.length})
          </button>
        )}
      </div>
      {message && <div role="alert" className="banner banner-warn">{message}</div>}
      {Boolean(result?.errors.length) && (
        <ul className="banner banner-warn" style={{ display: 'block', margin: 0, paddingLeft: 28 }} role="alert">
          {result?.errors.map((error, index) => <li key={index}>{error}</li>)}
        </ul>
      )}
      {resumes.length > 0 && (
        <div className="card table-wrap" style={{ maxHeight: 360, overflow: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr><th>Resume</th><th>Design</th><th>PDF</th></tr>
            </thead>
            <tbody>
              {resumes.map((resume, index) => (
                <tr key={index}>
                  <td>
                    <strong>{resume.fullName}</strong>
                    <div>{resume.targetRoleLabel}</div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>{resume.customFilename}</div>
                  </td>
                  <td>{RESUME_DESIGN_TEMPLATES.find(({ id }) => id === resume.designTemplate)?.label}</td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPdfPreviewTab(resume)}>
                        <Eye size={13} /> Preview
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => downloadResumePdf(resume)}>
                        <Download size={13} /> Download
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
