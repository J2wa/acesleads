export interface AcesDocPdfPayload {
  title: string;
  documentTypeLabel?: string;
  companyName?: string;
  targetCompanyName?: string;
  executiveSummary?: string;
  documentMarkdown: string;
  generatedBy?: string;
}

function sanitizePdfText(input: string): string {
  return (input || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\u2192/g, '->')
    .replace(/\u00B7/g, '|')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function pdfEscape(str: string): string {
  return sanitizePdfText(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function stripInlineMarkdown(text: string): string {
  return (text || '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .trim();
}

function wrapText(text: string, maxChars: number): string[] {
  const clean = sanitizePdfText(text).replace(/\r\n/g, '\n');
  const lines: string[] = [];
  for (const para of clean.split('\n')) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        if (word.length > maxChars) {
          for (let i = 0; i < word.length; i += maxChars) {
            lines.push(word.slice(i, i + maxChars));
          }
        } else {
          current = word;
        }
      } else if (current.length + 1 + word.length <= maxChars) {
        current = `${current} ${word}`;
      } else {
        lines.push(current);
        if (word.length > maxChars) {
          for (let i = 0; i < word.length; i += maxChars) {
            lines.push(word.slice(i, i + maxChars));
          }
          current = '';
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

class AcesDocPdfBuilder {
  private pages: string[][] = [];
  private cursorY = 740;
  private readonly pageWidth = 612;
  private readonly pageHeight = 792;
  private readonly marginX = 48;
  private readonly bottomMargin = 54;
  private readonly title: string;
  private readonly kicker: string;
  private readonly subtitle: string;

  constructor(payload: { title: string; kicker: string; subtitle: string }) {
    this.title = payload.title || 'ACES Intelligence Document';
    this.kicker = payload.kicker;
    this.subtitle = payload.subtitle;
    this.startNewPage(true);
  }

  private get currentPage(): string[] {
    return this.pages[this.pages.length - 1];
  }

  private startNewPage(isFirst: boolean) {
    const ops: string[] = [];
    if (isFirst) {
      // Royal Cobalt ACES header banner
      ops.push('0.082 0.282 0.929 rg');
      ops.push(`0 ${this.pageHeight - 92} ${this.pageWidth} 92 re f`);
      ops.push('0.039 0.078 0.188 rg');
      ops.push(`0 ${this.pageHeight - 95} ${this.pageWidth} 3 re f`);
      ops.push('1 1 1 rg');
      ops.push(
        `BT /F2 9 Tf ${this.marginX} ${this.pageHeight - 28} Td (${pdfEscape(this.kicker.slice(0, 72))}) Tj ET`
      );
      ops.push(
        `BT /F2 17 Tf ${this.marginX} ${this.pageHeight - 52} Td (${pdfEscape(this.title.slice(0, 56))}) Tj ET`
      );
      if (this.subtitle) {
        ops.push('0.84 0.90 1.0 rg');
        ops.push(
          `BT /F1 9 Tf ${this.marginX} ${this.pageHeight - 72} Td (${pdfEscape(this.subtitle.slice(0, 96))}) Tj ET`
        );
      }
      this.cursorY = this.pageHeight - 118;
    } else {
      ops.push('0.082 0.282 0.929 rg');
      ops.push(`0 ${this.pageHeight - 36} ${this.pageWidth} 36 re f`);
      ops.push('1 1 1 rg');
      ops.push(
        `BT /F2 9 Tf ${this.marginX} ${this.pageHeight - 22} Td (ACES INTELLIGENCE  |  ${pdfEscape(this.title.slice(0, 56))}) Tj ET`
      );
      this.cursorY = this.pageHeight - 58;
    }
    this.pages.push(ops);
  }

  private ensureSpace(neededHeight: number) {
    if (this.cursorY - neededHeight < this.bottomMargin) {
      this.startNewPage(false);
    }
  }

  addSectionHeading(title: string) {
    this.ensureSpace(34);
    this.cursorY -= 8;
    this.currentPage.push('0.082 0.282 0.929 rg');
    this.currentPage.push(`${this.marginX} ${this.cursorY - 2} 3 13 re f`);
    this.currentPage.push('0.039 0.078 0.188 rg');
    this.currentPage.push(
      `BT /F2 11.5 Tf ${this.marginX + 9} ${this.cursorY} Td (${pdfEscape(stripInlineMarkdown(title))}) Tj ET`
    );
    this.cursorY -= 8;
    this.currentPage.push('0.84 0.88 0.94 RG 0.6 w');
    this.currentPage.push(
      `${this.marginX} ${this.cursorY} m ${this.pageWidth - this.marginX} ${this.cursorY} l S`
    );
    this.cursorY -= 14;
  }

  addSubheading(title: string) {
    const lines = wrapText(stripInlineMarkdown(title), 78);
    this.ensureSpace(lines.length * 14 + 6);
    this.cursorY -= 4;
    for (const line of lines) {
      this.currentPage.push('0.039 0.078 0.188 rg');
      this.currentPage.push(
        `BT /F2 10 Tf ${this.marginX} ${this.cursorY} Td (${pdfEscape(line)}) Tj ET`
      );
      this.cursorY -= 14;
    }
    this.cursorY -= 2;
  }

  addBullet(text: string) {
    const clean = stripInlineMarkdown(text);
    if (!clean) return;
    const lines = wrapText(clean, 86);
    const lineHeight = 13.5;
    for (let i = 0; i < lines.length; i++) {
      this.ensureSpace(lineHeight + 2);
      this.currentPage.push('0.10 0.15 0.28 rg');
      const prefix = i === 0 ? '* ' : '  ';
      this.currentPage.push(
        `BT /F1 9.5 Tf ${this.marginX + 8} ${this.cursorY} Td (${pdfEscape(prefix + lines[i])}) Tj ET`
      );
      this.cursorY -= lineHeight;
    }
    this.cursorY -= 2;
  }

  addParagraph(text: string, options?: { bold?: boolean; muted?: boolean }) {
    const clean = stripInlineMarkdown(text);
    if (!clean) return;
    const lines = wrapText(clean, 92);
    const lineHeight = 13.5;
    const font = options?.bold ? '/F2' : '/F1';
    for (const line of lines) {
      if (!line) {
        this.cursorY -= 6;
        continue;
      }
      this.ensureSpace(lineHeight + 2);
      this.currentPage.push(options?.muted ? '0.35 0.40 0.50 rg' : '0.10 0.15 0.28 rg');
      this.currentPage.push(
        `BT ${font} 9.5 Tf ${this.marginX} ${this.cursorY} Td (${pdfEscape(line)}) Tj ET`
      );
      this.cursorY -= lineHeight;
    }
    this.cursorY -= 4;
  }

  addSpacer(px = 6) {
    this.cursorY -= px;
  }

  buildBytes(): Uint8Array {
    const totalPages = this.pages.length;
    for (let i = 0; i < totalPages; i++) {
      const ops = this.pages[i];
      ops.push('0.84 0.88 0.94 RG 0.5 w');
      ops.push(`${this.marginX} 38 m ${this.pageWidth - this.marginX} 38 l S`);
      ops.push('0.43 0.49 0.60 rg');
      ops.push(
        `BT /F1 8 Tf ${this.marginX} 24 Td (ACES Intelligence  |  https://acesintelligence.xyz) Tj ET`
      );
      ops.push(
        `BT /F1 8 Tf ${this.pageWidth - 96} 24 Td (Page ${i + 1} of ${totalPages}) Tj ET`
      );
    }

    const objects: string[] = [];
    const pageObjNums: number[] = [];

    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push('');
    objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
    objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

    let nextObj = 5;
    for (const pageOps of this.pages) {
      const pageNum = nextObj++;
      const contentNum = nextObj++;
      pageObjNums.push(pageNum);
      const streamData = pageOps.join('\n');
      objects.push(
        `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pageWidth} ${this.pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`
      );
      objects.push(
        `${contentNum} 0 obj\n<< /Length ${streamData.length} >>\nstream\n${streamData}\nendstream\nendobj\n`
      );
    }

    objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`;

    let pdf = '%PDF-1.4\n';
    const offsets: number[] = [0];
    for (const obj of objects) {
      offsets.push(pdf.length);
      pdf += obj;
    }
    const xrefStart = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (let i = 1; i < offsets.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

    return new TextEncoder().encode(pdf);
  }
}

export function buildAcesDocumentPdfBytes(payload: AcesDocPdfPayload): Uint8Array {
  const companyLabel = (payload.companyName || 'ACES INTELLIGENCE').toUpperCase();
  const typeLabel = (payload.documentTypeLabel || 'CLIENT DOCUMENT').toUpperCase();
  const dateLabel = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const subtitleParts = [
    payload.targetCompanyName ? `Prepared for: ${payload.targetCompanyName}` : '',
    `Date: ${dateLabel}`,
    payload.generatedBy ? `Prepared by: ${payload.generatedBy}` : '',
  ].filter(Boolean);

  const doc = new AcesDocPdfBuilder({
    title: payload.title,
    kicker: `${companyLabel}  |  ${typeLabel}`,
    subtitle: subtitleParts.join('  |  '),
  });

  if (payload.executiveSummary?.trim()) {
    doc.addSectionHeading('Executive Summary');
    doc.addParagraph(payload.executiveSummary);
  }

  const lines = (payload.documentMarkdown || '').replace(/\r\n/g, '\n').split('\n');
  let skippedTopH1 = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      doc.addSpacer(4);
      continue;
    }
    if (line.startsWith('# ') && !skippedTopH1) {
      skippedTopH1 = true;
      const h1Text = stripInlineMarkdown(line.slice(2));
      if (h1Text.toLowerCase() !== payload.title.trim().toLowerCase()) {
        doc.addSubheading(h1Text);
      }
      continue;
    }
    if (line.startsWith('## ')) {
      doc.addSectionHeading(line.slice(3));
      continue;
    }
    if (line.startsWith('### ') || line.startsWith('# ')) {
      doc.addSubheading(line.replace(/^#+\s+/, ''));
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      doc.addBullet(line.replace(/^[-*•]\s+/, ''));
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      doc.addBullet(line.replace(/^\d+\.\s+/, ''));
      continue;
    }
    if (/^---+$/.test(line)) {
      doc.addSpacer(4);
      continue;
    }
    const isStandaloneBold = /^\*\*[^*]+\*\*$/.test(line);
    doc.addParagraph(line, { bold: isStandaloneBold });
  }

  return doc.buildBytes();
}

export function downloadAcesDocumentPdf(payload: AcesDocPdfPayload): string {
  const bytes = buildAcesDocumentPdfBytes(payload);
  const slug =
    (payload.title || 'aces-document')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'aces-document';
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename = `ACES-${slug}-${dateTag}.pdf`;

  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return filename;
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMarkdownAsHtml(markdown: string): string {
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  const formatInline = (txt: string) =>
    escapeHtml(txt)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith('## ')) {
      closeList();
      htmlParts.push(`<h2>${formatInline(line.slice(3))}</h2>`);
    } else if (line.startsWith('### ')) {
      closeList();
      htmlParts.push(`<h3>${formatInline(line.slice(4))}</h3>`);
    } else if (line.startsWith('# ')) {
      closeList();
      htmlParts.push(`<div class="doc-title">${formatInline(line.slice(2))}</div>`);
    } else if (/^[-*•]\s+/.test(line)) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${formatInline(line.replace(/^[-*•]\s+/, ''))}</li>`);
    } else {
      closeList();
      htmlParts.push(`<p>${formatInline(line)}</p>`);
    }
  }
  closeList();
  return htmlParts.join('\n');
}

export function openPrintableAcesDocument(payload: AcesDocPdfPayload): void {
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) return;

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(payload.title)} — ACES Intelligence</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0a1430; margin: 0; padding: 30px; line-height: 1.58; max-width: 820px; margin-inline: auto; }
  .banner { background: #1548ed; color: #fff; padding: 22px 26px; border-radius: 12px; border-bottom: 4px solid #0a1430; margin-bottom: 22px; }
  .banner small { font-family: ui-monospace, monospace; letter-spacing: .12em; text-transform: uppercase; opacity: .88; font-size: 11px; }
  .banner h1 { margin: 6px 0 4px; font-size: 23px; letter-spacing: -0.02em; }
  .banner .meta { font-size: 12.5px; opacity: .9; }
  .summary-box { background: #f3f6ff; border: 1px solid #d5e0fa; border-radius: 10px; padding: 14px 16px; margin-bottom: 18px; font-size: 13.5px; }
  h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.06em; color: #1548ed; border-bottom: 1px solid #dce3f2; padding-bottom: 5px; margin: 20px 0 8px; }
  h3 { font-size: 15px; color: #0a1430; margin: 14px 0 4px; }
  .doc-title { font-size: 16px; font-weight: 700; color: #0a1430; margin: 8px 0; }
  p { font-size: 13.5px; margin: 4px 0 9px; color: #1d2b4f; }
  ul { margin: 4px 0 12px; padding-left: 20px; }
  li { font-size: 13.5px; margin-bottom: 4px; color: #1d2b4f; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom:14px;text-align:right;">
    <button onclick="window.print()" style="background:#1548ed;color:#fff;border:0;padding:8px 16px;border-radius:999px;font-weight:700;cursor:pointer;">Print / Save as PDF</button>
  </div>
  <div class="banner">
    <small>${escapeHtml(payload.companyName || 'ACES INTELLIGENCE')} · ${escapeHtml(payload.documentTypeLabel || 'CLIENT DOCUMENT')}</small>
    <h1>${escapeHtml(payload.title)}</h1>
    <div class="meta">
      ${payload.targetCompanyName ? `Prepared for: ${escapeHtml(payload.targetCompanyName)} · ` : ''}Date: ${escapeHtml(new Date().toLocaleDateString())}${payload.generatedBy ? ` · Prepared by: ${escapeHtml(payload.generatedBy)}` : ''}
    </div>
  </div>
  ${payload.executiveSummary ? `<div class="summary-box"><strong>Executive Summary:</strong> ${escapeHtml(payload.executiveSummary)}</div>` : ''}
  <div>
    ${renderMarkdownAsHtml(payload.documentMarkdown)}
  </div>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
