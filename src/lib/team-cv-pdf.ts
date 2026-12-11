import type {
  ResumeDesignTemplate,
  TeamCvCoverageSummary,
} from './types';

export interface TeamCvPdfPayload {
  title: string;
  projectName?: string;
  clientName?: string;
  submissionHeader?: string;
  anonymized?: boolean;
  contactLine?: string;
  teamCvMarkdown: string;
  coverageSummary?: TeamCvCoverageSummary;
  designTemplate?: ResumeDesignTemplate;
  customFilename?: string;
}

interface ThemeColors {
  headerBg: string | null;
  accentBar: string;
  snapshotBg: string;
  headerText: string;
  headerSub: string;
  headerContact: string;
  sectionText: string;
  ruleStroke: string;
  bodyText: string;
  mutedText: string;
  leftSidebar?: boolean;
  centeredHeader?: boolean;
  compact?: boolean;
  serif?: boolean;
}

const TEAM_PDF_THEMES: Partial<Record<ResumeDesignTemplate, ThemeColors>> & {
  cobalt_executive: ThemeColors;
} = {
  cobalt_executive: {
    headerBg: '0.039 0.078 0.188 rg',
    accentBar: '0.082 0.282 0.929 rg',
    snapshotBg: '0.945 0.965 1.0 rg',
    headerText: '1 1 1 rg',
    headerSub: '0.80 0.87 1.0 rg',
    headerContact: '0.70 0.78 0.95 rg',
    sectionText: '0.039 0.078 0.188 rg',
    ruleStroke: '0.84 0.88 0.94 RG',
    bodyText: '0.10 0.15 0.28 rg',
    mutedText: '0.43 0.49 0.60 rg',
  },
  slate_minimal: {
    headerBg: null,
    accentBar: '0.20 0.25 0.33 rg',
    snapshotBg: '0.96 0.97 0.98 rg',
    headerText: '0.06 0.09 0.16 rg',
    headerSub: '0.28 0.33 0.41 rg',
    headerContact: '0.39 0.45 0.55 rg',
    sectionText: '0.06 0.09 0.16 rg',
    ruleStroke: '0.80 0.84 0.89 RG',
    bodyText: '0.14 0.19 0.27 rg',
    mutedText: '0.45 0.50 0.58 rg',
  },
  editorial_serif: {
    headerBg: null,
    accentBar: '0.35 0.24 0.16 rg',
    snapshotBg: '0.975 0.97 0.96 rg',
    headerText: '0.09 0.08 0.08 rg',
    headerSub: '0.32 0.28 0.25 rg',
    headerContact: '0.38 0.34 0.31 rg',
    sectionText: '0.12 0.10 0.09 rg',
    ruleStroke: '0.75 0.72 0.69 RG',
    bodyText: '0.13 0.12 0.12 rg',
    mutedText: '0.44 0.40 0.38 rg',
    centeredHeader: true,
    serif: true,
  },
  emerald_modern: {
    headerBg: '0.95 0.98 0.97 rg',
    accentBar: '0.059 0.463 0.431 rg',
    snapshotBg: '0.94 0.98 0.97 rg',
    headerText: '0.04 0.20 0.19 rg',
    headerSub: '0.059 0.463 0.431 rg',
    headerContact: '0.25 0.37 0.36 rg',
    sectionText: '0.04 0.25 0.23 rg',
    ruleStroke: '0.78 0.88 0.86 RG',
    bodyText: '0.10 0.18 0.18 rg',
    mutedText: '0.38 0.47 0.46 rg',
    leftSidebar: true,
  },
  charcoal_compact: {
    headerBg: '0.118 0.161 0.231 rg',
    accentBar: '0.278 0.333 0.412 rg',
    snapshotBg: '0.95 0.96 0.97 rg',
    headerText: '0.98 0.98 0.99 rg',
    headerSub: '0.82 0.86 0.92 rg',
    headerContact: '0.72 0.78 0.86 rg',
    sectionText: '0.118 0.161 0.231 rg',
    ruleStroke: '0.82 0.84 0.88 RG',
    bodyText: '0.12 0.15 0.20 rg',
    mutedText: '0.42 0.47 0.54 rg',
    compact: true,
  },
};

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

class TeamCvPdfDoc {
  private pages: string[][] = [];
  private cursorY = 740;
  private readonly pageWidth = 612;
  private readonly pageHeight = 792;
  private readonly marginX: number;
  private readonly bottomMargin = 54;
  private readonly title: string;
  private readonly subtitle: string;
  private readonly submissionHeader: string;
  private readonly contactLine: string;
  private readonly snapshotLine1: string;
  private readonly snapshotLine2: string;
  private readonly template: ResumeDesignTemplate;
  private readonly theme: ThemeColors;
  private readonly bodyFont: string;
  private readonly boldFont: string;
  private readonly bodyLineHeight: number;
  private readonly wrapWidth: number;

  constructor(payload: {
    title: string;
    subtitle: string;
    submissionHeader: string;
    contactLine: string;
    snapshotLine1: string;
    snapshotLine2: string;
    template: ResumeDesignTemplate;
  }) {
    this.title = payload.title || 'ACES Project Team CV';
    this.subtitle = payload.subtitle;
    this.submissionHeader = payload.submissionHeader || 'Submitted by ACES Intelligence';
    this.contactLine = payload.contactLine;
    this.snapshotLine1 = payload.snapshotLine1;
    this.snapshotLine2 = payload.snapshotLine2;
    this.template = payload.template;
    this.theme = TEAM_PDF_THEMES[payload.template] || TEAM_PDF_THEMES.cobalt_executive;
    this.bodyFont = this.theme.serif ? '/F3' : '/F1';
    this.boldFont = this.theme.serif ? '/F4' : '/F2';
    this.marginX = this.theme.leftSidebar ? 58 : this.theme.compact ? 42 : 48;
    this.bodyLineHeight = this.theme.compact ? 12.2 : 13.4;
    this.wrapWidth = this.theme.compact ? 98 : this.theme.leftSidebar ? 86 : 90;
    this.startNewPage(true);
  }

  private get currentPage(): string[] {
    return this.pages[this.pages.length - 1];
  }

  private centeredX(text: string, fontSize: number): number {
    const approxWidth = text.length * fontSize * 0.48;
    return Math.max(this.marginX, Math.round((this.pageWidth - approxWidth) / 2));
  }

  private startNewPage(isFirst: boolean) {
    const ops: string[] = [];
    const theme = this.theme;

    if (theme.leftSidebar) {
      ops.push(theme.accentBar);
      ops.push(`0 0 14 ${this.pageHeight} re f`);
    }

    if (isFirst) {
      if (this.template === 'cobalt_executive' || this.template === 'charcoal_compact') {
        const bannerHeight = 84 + (this.subtitle ? 15 : 0) + (this.contactLine ? 14 : 0);
        if (theme.headerBg) {
          ops.push(theme.headerBg);
          ops.push(`0 ${this.pageHeight - bannerHeight} ${this.pageWidth} ${bannerHeight} re f`);
        }
        ops.push(theme.accentBar);
        ops.push(`0 ${this.pageHeight - bannerHeight - 3} ${this.pageWidth} 3 re f`);

        let y = this.pageHeight - 28;
        ops.push(theme.headerSub);
        ops.push(
          `BT ${this.boldFont} 8.5 Tf ${this.marginX} ${y} Td (${pdfEscape(this.submissionHeader.toUpperCase().slice(0, 82))}) Tj ET`
        );
        y -= 20;
        ops.push(theme.headerText);
        ops.push(
          `BT ${this.boldFont} 16 Tf ${this.marginX} ${y} Td (${pdfEscape(this.title.slice(0, 62))}) Tj ET`
        );
        if (this.subtitle) {
          y -= 16;
          ops.push(theme.headerSub);
          ops.push(
            `BT ${this.bodyFont} 9.5 Tf ${this.marginX} ${y} Td (${pdfEscape(this.subtitle.slice(0, 90))}) Tj ET`
          );
        }
        if (this.contactLine) {
          y -= 14;
          ops.push(theme.headerContact);
          ops.push(
            `BT ${this.bodyFont} 8.2 Tf ${this.marginX} ${y} Td (${pdfEscape(this.contactLine.slice(0, 104))}) Tj ET`
          );
        }
        this.cursorY = this.pageHeight - bannerHeight - 16;
      } else if (theme.centeredHeader) {
        let y = this.pageHeight - 38;
        const cleanSub = sanitizePdfText(this.submissionHeader.toUpperCase()).slice(0, 74);
        ops.push(theme.mutedText);
        ops.push(
          `BT ${this.boldFont} 8.2 Tf ${this.centeredX(cleanSub, 8.2)} ${y} Td (${pdfEscape(cleanSub)}) Tj ET`
        );
        y -= 18;
        const cleanTitle = sanitizePdfText(this.title).slice(0, 62);
        ops.push(theme.headerText);
        ops.push(
          `BT ${this.boldFont} 17.5 Tf ${this.centeredX(cleanTitle, 17.5)} ${y} Td (${pdfEscape(cleanTitle)}) Tj ET`
        );
        if (this.subtitle) {
          y -= 15;
          const cleanProj = sanitizePdfText(this.subtitle).slice(0, 86);
          ops.push(theme.headerSub);
          ops.push(
            `BT ${this.bodyFont} 9.5 Tf ${this.centeredX(cleanProj, 9.5)} ${y} Td (${pdfEscape(cleanProj)}) Tj ET`
          );
        }
        if (this.contactLine) {
          y -= 13;
          const cleanContact = sanitizePdfText(this.contactLine).slice(0, 100);
          ops.push(theme.headerContact);
          ops.push(
            `BT ${this.bodyFont} 8.2 Tf ${this.centeredX(cleanContact, 8.2)} ${y} Td (${pdfEscape(cleanContact)}) Tj ET`
          );
        }
        y -= 10;
        ops.push(`${theme.ruleStroke} 1.0 w`);
        ops.push(`${this.marginX} ${y} m ${this.pageWidth - this.marginX} ${y} l S`);
        this.cursorY = y - 16;
      } else {
        const bannerHeight = 82 + (this.subtitle ? 14 : 0) + (this.contactLine ? 14 : 0);
        if (theme.headerBg) {
          ops.push(theme.headerBg);
          ops.push(`14 ${this.pageHeight - bannerHeight} ${this.pageWidth - 14} ${bannerHeight} re f`);
        }
        let y = this.pageHeight - 30;
        ops.push(theme.mutedText);
        ops.push(
          `BT ${this.boldFont} 8.2 Tf ${this.marginX} ${y} Td (${pdfEscape(this.submissionHeader.toUpperCase().slice(0, 82))}) Tj ET`
        );
        y -= 19;
        ops.push(theme.headerText);
        ops.push(
          `BT ${this.boldFont} 16.5 Tf ${this.marginX} ${y} Td (${pdfEscape(this.title.slice(0, 62))}) Tj ET`
        );
        if (this.subtitle) {
          y -= 15;
          ops.push(theme.headerSub);
          ops.push(
            `BT ${this.bodyFont} 9.5 Tf ${this.marginX} ${y} Td (${pdfEscape(this.subtitle.slice(0, 90))}) Tj ET`
          );
        }
        if (this.contactLine) {
          y -= 14;
          ops.push(theme.headerContact);
          ops.push(
            `BT ${this.bodyFont} 8.2 Tf ${this.marginX} ${y} Td (${pdfEscape(this.contactLine.slice(0, 104))}) Tj ET`
          );
        }
        y -= 10;
        ops.push(`${theme.ruleStroke} 1.0 w`);
        ops.push(`${this.marginX} ${y} m ${this.pageWidth - this.marginX} ${y} l S`);
        this.cursorY = y - 16;
      }

      // Page 1 Pod Snapshot Bar
      if (this.snapshotLine1) {
        const boxH = this.snapshotLine2 ? 38 : 24;
        const boxW = this.pageWidth - this.marginX * 2;
        const boxY = this.cursorY - boxH;
        ops.push(theme.snapshotBg);
        ops.push(`${this.marginX} ${boxY} ${boxW} ${boxH} re f`);
        ops.push(theme.accentBar);
        ops.push(`${this.marginX} ${boxY} 3 ${boxH} re f`);
        ops.push(theme.sectionText);
        ops.push(
          `BT ${this.boldFont} 8.6 Tf ${this.marginX + 10} ${this.cursorY - 14} Td (${pdfEscape(this.snapshotLine1.slice(0, 92))}) Tj ET`
        );
        if (this.snapshotLine2) {
          ops.push(theme.bodyText);
          ops.push(
            `BT ${this.bodyFont} 8.3 Tf ${this.marginX + 10} ${this.cursorY - 28} Td (${pdfEscape(this.snapshotLine2.slice(0, 96))}) Tj ET`
          );
        }
        this.cursorY = boxY - 14;
      }
    } else {
      if (this.template === 'cobalt_executive' || this.template === 'charcoal_compact') {
        if (theme.headerBg) {
          ops.push(theme.headerBg);
          ops.push(`0 ${this.pageHeight - 34} ${this.pageWidth} 34 re f`);
        }
        ops.push(theme.headerText);
        ops.push(
          `BT ${this.boldFont} 9 Tf ${this.marginX} ${this.pageHeight - 22} Td (${pdfEscape(this.title.slice(0, 58))}  |  ${pdfEscape(this.submissionHeader.slice(0, 34))}) Tj ET`
        );
        this.cursorY = this.pageHeight - 54;
      } else {
        ops.push(theme.mutedText);
        ops.push(
          `BT ${this.boldFont} 8.5 Tf ${this.marginX} ${this.pageHeight - 26} Td (${pdfEscape(this.title.slice(0, 58))}  |  ${pdfEscape(this.submissionHeader.slice(0, 34))}) Tj ET`
        );
        ops.push(`${theme.ruleStroke} 0.6 w`);
        ops.push(
          `${this.marginX} ${this.pageHeight - 33} m ${this.pageWidth - this.marginX} ${this.pageHeight - 33} l S`
        );
        this.cursorY = this.pageHeight - 50;
      }
    }

    this.pages.push(ops);
  }

  private ensureSpace(neededHeight: number) {
    if (this.cursorY - neededHeight < this.bottomMargin) {
      this.startNewPage(false);
    }
  }

  addSectionHeading(title: string) {
    this.ensureSpace(32);
    this.cursorY -= 8;
    if (this.template === 'cobalt_executive' || this.template === 'emerald_modern') {
      this.currentPage.push(this.theme.accentBar);
      this.currentPage.push(`${this.marginX} ${this.cursorY - 2} 3 12 re f`);
    }
    const textX =
      this.template === 'cobalt_executive' || this.template === 'emerald_modern'
        ? this.marginX + 9
        : this.marginX;
    this.currentPage.push(this.theme.sectionText);
    this.currentPage.push(
      `BT ${this.boldFont} 10.8 Tf ${textX} ${this.cursorY} Td (${pdfEscape(title.toUpperCase())}) Tj ET`
    );
    this.cursorY -= 6;
    this.currentPage.push(`${this.theme.ruleStroke} 0.6 w`);
    this.currentPage.push(
      `${this.marginX} ${this.cursorY} m ${this.pageWidth - this.marginX} ${this.cursorY} l S`
    );
    this.cursorY -= 13;
  }

  addMemberHeading(title: string) {
    const lines = wrapText(stripInlineMarkdown(title), 80);
    this.ensureSpace(lines.length * 14 + 8);
    this.cursorY -= 5;
    for (const line of lines) {
      this.currentPage.push(this.theme.sectionText);
      this.currentPage.push(
        `BT ${this.boldFont} 9.9 Tf ${this.marginX} ${this.cursorY} Td (${pdfEscape(line)}) Tj ET`
      );
      this.cursorY -= 13;
    }
    this.cursorY -= 2;
  }

  addBullet(text: string) {
    const clean = stripInlineMarkdown(text);
    if (!clean) return;
    const lines = wrapText(clean, this.wrapWidth - 4);
    for (let i = 0; i < lines.length; i++) {
      this.ensureSpace(this.bodyLineHeight + 2);
      this.currentPage.push(this.theme.bodyText);
      const prefix = i === 0 ? '* ' : '  ';
      this.currentPage.push(
        `BT ${this.bodyFont} ${this.theme.compact ? 9.0 : 9.4} Tf ${this.marginX + 8} ${this.cursorY} Td (${pdfEscape(prefix + lines[i])}) Tj ET`
      );
      this.cursorY -= this.bodyLineHeight;
    }
    this.cursorY -= 1.8;
  }

  addParagraph(text: string, bold = false) {
    const clean = stripInlineMarkdown(text);
    if (!clean) return;
    const lines = wrapText(clean, this.wrapWidth);
    const font = bold ? this.boldFont : this.bodyFont;
    for (const line of lines) {
      if (!line) {
        this.cursorY -= 5;
        continue;
      }
      this.ensureSpace(this.bodyLineHeight + 2);
      this.currentPage.push(this.theme.bodyText);
      this.currentPage.push(
        `BT ${font} ${this.theme.compact ? 9.0 : 9.4} Tf ${this.marginX} ${this.cursorY} Td (${pdfEscape(line)}) Tj ET`
      );
      this.cursorY -= this.bodyLineHeight;
    }
    this.cursorY -= 3.5;
  }

  addSpacer(px = 5) {
    this.cursorY -= px;
  }

  buildBytes(): Uint8Array {
    const totalPages = this.pages.length;
    for (let i = 0; i < totalPages; i++) {
      const ops = this.pages[i];
      ops.push(`${this.theme.ruleStroke} 0.5 w`);
      ops.push(`${this.marginX} 38 m ${this.pageWidth - this.marginX} 38 l S`);
      ops.push(this.theme.mutedText);
      const footerLeft = `${this.submissionHeader}  |  ${this.title}`;
      ops.push(
        `BT ${this.bodyFont} 8 Tf ${this.marginX} 24 Td (${pdfEscape(footerLeft.slice(0, 82))}) Tj ET`
      );
      ops.push(
        `BT ${this.bodyFont} 8 Tf ${this.pageWidth - 96} 24 Td (Page ${i + 1} of ${totalPages}) Tj ET`
      );
    }

    const objects: string[] = [];
    const pageObjNums: number[] = [];

    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push('');
    objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
    objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');
    objects.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>\nendobj\n');
    objects.push('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n');

    let nextObj = 7;
    for (const pageOps of this.pages) {
      const pageNum = nextObj++;
      const contentNum = nextObj++;
      pageObjNums.push(pageNum);
      const streamData = pageOps.join('\n');
      objects.push(
        `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pageWidth} ${this.pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`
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

export function buildTeamCvPdfBytes(payload: TeamCvPdfPayload): Uint8Array {
  const cov = payload.coverageSummary;
  const sub = [
    payload.clientName ? `Client: ${payload.clientName}` : '',
    payload.projectName ? `Project: ${payload.projectName}` : '',
    payload.anonymized ? 'ANONYMIZED BLIND ROSTER' : '',
  ]
    .filter(Boolean)
    .join('  |  ');

  const snapshotLine1 = cov
    ? `Pod Snapshot: ${cov.total_members} Specialist(s) (${cov.lead_count} Lead/QA, ${cov.specialist_count} Core)${
        cov.language_coverage.length > 0
          ? `  |  Languages: ${cov.language_coverage.slice(0, 3).map((l) => `${l.language} (${l.member_count})`).join(', ')}`
          : ''
      }`
    : '';
  const snapshotLine2 =
    cov && (cov.top_tools.length > 0 || cov.top_skills.length > 0)
      ? `${cov.top_skills.length > 0 ? `Focus: ${cov.top_skills.slice(0, 4).join(', ')}` : ''}${
          cov.top_tools.length > 0 ? `  |  Tools: ${cov.top_tools.slice(0, 4).join(', ')}` : ''
        }`
      : '';

  const doc = new TeamCvPdfDoc({
    title: payload.title,
    subtitle: sub,
    submissionHeader: payload.submissionHeader || 'Submitted by ACES Intelligence',
    contactLine: (payload.contactLine || '').trim(),
    snapshotLine1,
    snapshotLine2,
    template: payload.designTemplate || 'cobalt_executive',
  });

  const lines = (payload.teamCvMarkdown || '').replace(/\r\n/g, '\n').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      doc.addSpacer(4);
      continue;
    }
    if (line.startsWith('## ')) {
      doc.addSectionHeading(stripInlineMarkdown(line.slice(3)));
      continue;
    }
    if (line.startsWith('### ') || line.startsWith('# ')) {
      doc.addMemberHeading(line.replace(/^#+\s+/, ''));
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
    doc.addParagraph(line, /^\*\*[^*]+\*\*$/.test(line));
  }

  return doc.buildBytes();
}

export function downloadTeamCvPdf(payload: TeamCvPdfPayload): string {
  const bytes = buildTeamCvPdfBytes(payload);
  let filename = (payload.customFilename || 'ACES_Team_CV.pdf').trim();
  if (!filename.toLowerCase().endsWith('.pdf')) filename = `${filename}.pdf`;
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

export function openTeamCvPdfPreviewTab(payload: TeamCvPdfPayload): void {
  const bytes = buildTeamCvPdfBytes(payload);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank', 'noopener,noreferrer');
  if (!win) {
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    return;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function escapeHtml(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderMdHtml(md: string): string {
  const lines = (md || '').replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };
  const fmt = (txt: string) =>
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
      out.push(`<h2>${fmt(line.slice(3))}</h2>`);
    } else if (line.startsWith('### ') || line.startsWith('# ')) {
      closeList();
      out.push(`<h3>${fmt(line.replace(/^#+\s+/, ''))}</h3>`);
    } else if (/^[-*•]\s+/.test(line)) {
      if (!inList) {
        out.push('<ul>');
        inList = true;
      }
      out.push(`<li>${fmt(line.replace(/^[-*•]\s+/, ''))}</li>`);
    } else {
      closeList();
      out.push(`<p>${fmt(line)}</p>`);
    }
  }
  closeList();
  return out.join('\n');
}

export function openPrintableTeamCv(payload: TeamCvPdfPayload): void {
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) return;
  const tpl = payload.designTemplate || 'cobalt_executive';
  const fontStack =
    tpl === 'editorial_serif'
      ? 'Georgia, "Times New Roman", serif'
      : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  const bannerCss =
    tpl === 'slate_minimal'
      ? 'background:#ffffff;color:#0f172a;border-bottom:2px solid #334155;padding:16px 4px;'
      : tpl === 'editorial_serif'
        ? 'background:#ffffff;color:#181412;text-align:center;border-bottom:3px double #78716c;padding:16px 4px;'
        : tpl === 'emerald_modern'
          ? 'background:#f2fbf9;color:#0b3b36;border-left:8px solid #0f766e;padding:20px 24px;border-radius:10px;'
          : tpl === 'charcoal_compact'
            ? 'background:#1e293b;color:#fff;border-bottom:4px solid #475569;padding:18px 22px;border-radius:10px;'
            : 'background:#0a1430;color:#fff;border-bottom:4px solid #1548ed;padding:22px 26px;border-radius:12px;';

  const cov = payload.coverageSummary;
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(payload.title)}</title>
<style>
  body { font-family: ${fontStack}; color: #0a1430; margin: 0 auto; padding: 30px; line-height: 1.52; max-width: 840px; }
  .banner { ${bannerCss} margin-bottom: 18px; }
  .banner .kicker { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.85; font-weight: 700; }
  .banner h1 { margin: 4px 0; font-size: 23px; letter-spacing: -0.02em; }
  .banner .sub { font-size: 13px; opacity: 0.9; }
  .snapshot { background: #f4f7ff; border-left: 4px solid #1548ed; padding: 10px 14px; border-radius: 6px; font-size: 12.5px; margin-bottom: 16px; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; color: #1548ed; border-bottom: 1px solid #dce3f2; padding-bottom: 4px; margin: 18px 0 8px; }
  h3 { font-size: 14.5px; color: #0a1430; margin: 14px 0 4px; }
  p { font-size: 13px; margin: 4px 0 8px; color: #1d2b4f; }
  ul { margin: 4px 0 10px; padding-left: 20px; }
  li { font-size: 13px; margin-bottom: 4px; color: #1d2b4f; }
  .toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="toolbar no-print">
    <span style="font-size:12px;color:#5a6680;">ACES Team / Project CV Packet</span>
    <button onclick="window.print()" style="background:#1548ed;color:#fff;border:0;padding:8px 16px;border-radius:999px;font-weight:700;cursor:pointer;">Print / Save as PDF</button>
  </div>
  <div class="banner">
    <div class="kicker">${escapeHtml(payload.submissionHeader || 'Submitted by ACES Intelligence')}</div>
    <h1>${escapeHtml(payload.title)}</h1>
    <div class="sub">${escapeHtml([payload.clientName, payload.projectName, payload.anonymized ? 'ANONYMIZED BLIND ROSTER' : ''].filter(Boolean).join(' · '))}</div>
  </div>
  ${
    cov
      ? `<div class="snapshot"><strong>Pod Snapshot:</strong> ${cov.total_members} Specialist(s) (${cov.lead_count} Lead/QA, ${cov.specialist_count} Core)${
          cov.language_coverage.length > 0
            ? ` · <strong>Languages:</strong> ${escapeHtml(cov.language_coverage.map((l) => `${l.language} (${l.member_count})`).join(', '))}`
            : ''
        }</div>`
      : ''
  }
  ${renderMdHtml(payload.teamCvMarkdown)}
</body>
</html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
}
