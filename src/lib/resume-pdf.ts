import type { ResumeDesignTemplate } from './types';

export interface ResumePdfExportPayload {
  fullName: string;
  headline?: string;
  targetRoleLabel?: string;
  email?: string;
  phone?: string;
  location?: string;
  domain?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  projectLabel?: string;
  contactLine?: string;
  resumeMarkdown: string;
  designTemplate?: ResumeDesignTemplate;
  customFilename?: string;
  submissionHeader?: string;
  compactOnePage?: boolean;
  footerNote?: string;
}

interface ThemeColors {
  headerBg: string | null;
  headerBorder?: string | null;
  accentBar: string;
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
  monospaceContact?: boolean;
  fullWidthHeader?: boolean;
  sectionAccent?: boolean;
}

function createPdfTheme(
  palette: { background: string | null; accent: string; ink: string; onBanner: string; rule: string },
  layout: Pick<ThemeColors, 'leftSidebar' | 'centeredHeader' | 'compact' | 'serif' | 'monospaceContact' | 'fullWidthHeader' | 'sectionAccent'>
): ThemeColors {
  return {
    headerBg: palette.background ? `${palette.background} rg` : null,
    accentBar: `${palette.accent} rg`,
    headerText: `${palette.onBanner} rg`,
    headerSub: `${palette.onBanner} rg`,
    headerContact: `${palette.onBanner} rg`,
    sectionText: `${palette.ink} rg`,
    ruleStroke: `${palette.rule} RG`,
    bodyText: '0.12 0.14 0.17 rg',
    mutedText: '0.37 0.39 0.42 rg',
    ...layout,
  };
}

const PDF_THEMES: Record<ResumeDesignTemplate, ThemeColors> = {
  cobalt_executive: {
    headerBg: '0.039 0.078 0.188 rg', // Deep Navy
    accentBar: '0.082 0.282 0.929 rg', // Royal Cobalt
    headerText: '1 1 1 rg',
    headerSub: '0.80 0.87 1.0 rg',
    headerContact: '0.70 0.78 0.95 rg',
    sectionText: '0.039 0.078 0.188 rg',
    ruleStroke: '0.84 0.88 0.94 RG',
    bodyText: '0.10 0.15 0.28 rg',
    mutedText: '0.43 0.49 0.60 rg',
    fullWidthHeader: true,
    sectionAccent: true,
  },
  slate_minimal: {
    headerBg: null,
    accentBar: '0.20 0.25 0.33 rg', // Deep Slate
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
    accentBar: '0.35 0.24 0.16 rg', // Warm Ink Umber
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
    headerBg: '0.95 0.98 0.97 rg', // Soft Sage Tint
    accentBar: '0.059 0.463 0.431 rg', // Deep Emerald (#0f766e)
    headerText: '0.04 0.20 0.19 rg',
    headerSub: '0.059 0.463 0.431 rg',
    headerContact: '0.25 0.37 0.36 rg',
    sectionText: '0.04 0.25 0.23 rg',
    ruleStroke: '0.78 0.88 0.86 RG',
    bodyText: '0.10 0.18 0.18 rg',
    mutedText: '0.38 0.47 0.46 rg',
    leftSidebar: true,
    sectionAccent: true,
  },
  charcoal_compact: {
    headerBg: '0.118 0.161 0.231 rg', // Charcoal Slate (#1e293b)
    accentBar: '0.278 0.333 0.412 rg',
    headerText: '0.98 0.98 0.99 rg',
    headerSub: '0.82 0.86 0.92 rg',
    headerContact: '0.72 0.78 0.86 rg',
    sectionText: '0.118 0.161 0.231 rg',
    ruleStroke: '0.82 0.84 0.88 RG',
    bodyText: '0.12 0.15 0.20 rg',
    mutedText: '0.42 0.47 0.54 rg',
    compact: true,
    monospaceContact: true,
    fullWidthHeader: true,
  },
  aubergine_banded: createPdfTheme(
    { background: '0.22 0.10 0.25', accent: '0.71 0.50 0.21', ink: '0.31 0.16 0.33', onBanner: '1 0.97 0.92', rule: '0.83 0.77 0.82' },
    { fullWidthHeader: true, serif: true, sectionAccent: true }
  ),
  terracotta_sidebar: createPdfTheme(
    { background: '0.98 0.92 0.88', accent: '0.64 0.29 0.20', ink: '0.48 0.22 0.14', onBanner: '0.31 0.16 0.13', rule: '0.86 0.74 0.67' },
    { leftSidebar: true, sectionAccent: true }
  ),
  blue_centered: createPdfTheme(
    { background: null, accent: '0.10 0.33 0.50', ink: '0.10 0.29 0.45', onBanner: '0.08 0.19 0.32', rule: '0.51 0.67 0.80' },
    { centeredHeader: true }
  ),
  olive_compact: createPdfTheme(
    { background: '0.92 0.94 0.85', accent: '0.33 0.40 0.20', ink: '0.24 0.31 0.16', onBanner: '0.15 0.21 0.11', rule: '0.72 0.76 0.62' },
    { fullWidthHeader: true, compact: true, monospaceContact: true }
  ),
  graphite_classic: createPdfTheme(
    { background: null, accent: '0.21 0.21 0.21', ink: '0.18 0.18 0.18', onBanner: '0.11 0.11 0.11', rule: '0.62 0.62 0.62' },
    { serif: true }
  ),
};

function sanitizePdfText(input: string): string {
  return (input || '').normalize('NFC')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\u2192/g, '->')
    .replace(/\u00B7/g, '|')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA1-\xFF\n]/g, ' ');
}

function pdfEscape(str: string): string {
  return sanitizePdfText(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[\xA1-\xFF]/g, (char) => `\\${char.charCodeAt(0).toString(8)}`);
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

class ResumePdfDoc {
  private pages: string[][] = [];
  private cursorY = 740;
  private readonly pageWidth = 612; // US Letter 8.5 in
  private readonly pageHeight = 792; // US Letter 11 in
  private readonly marginX: number;
  private readonly bottomMargin: number;
  private readonly fullName: string;
  private readonly headline: string;
  private readonly targetRoleLabel: string;
  private readonly contactLine: string;
  private readonly projectLabel: string;
  private readonly submissionHeader: string;
  private readonly compactOnePage: boolean;
  private readonly footerNote: string;
  private readonly theme: ThemeColors;
  private readonly bodyFont: string;
  private readonly boldFont: string;
  private readonly monoFont = '/F5';
  private readonly bodyLineHeight: number;
  private readonly wrapWidth: number;

  constructor(payload: {
    fullName: string;
    headline: string;
    targetRoleLabel: string;
    contactLine: string;
    projectLabel: string;
    submissionHeader?: string;
    compactOnePage?: boolean;
    footerNote: string;
    template: ResumeDesignTemplate;
  }) {
    this.fullName = payload.fullName || 'Candidate Resume';
    this.headline = payload.headline;
    this.targetRoleLabel = payload.targetRoleLabel;
    this.contactLine = payload.contactLine;
    this.projectLabel = payload.projectLabel;
    this.submissionHeader = (payload.submissionHeader || '').trim();
    this.compactOnePage = Boolean(payload.compactOnePage);
    this.footerNote = payload.footerNote;
    this.theme = PDF_THEMES[payload.template] || PDF_THEMES.cobalt_executive;
    this.bodyFont = this.theme.serif ? '/F3' : '/F1';
    this.boldFont = this.theme.serif ? '/F4' : '/F2';
    this.marginX = this.theme.leftSidebar ? 58 : this.theme.compact || this.compactOnePage ? 42 : 48;
    this.bottomMargin = this.compactOnePage ? 42 : 54;
    this.bodyLineHeight = this.compactOnePage ? 11.4 : this.theme.compact ? 12.2 : 13.5;
    this.wrapWidth = this.compactOnePage ? 96 : this.theme.compact ? 98 : this.theme.leftSidebar ? 86 : 90;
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
      const contactLines = this.contactLine ? wrapText(this.contactLine, 100) : [];
      if (theme.fullWidthHeader) {
        const hasTarget = Boolean(this.targetRoleLabel);
        const bannerHeight =
          (this.theme.compact ? 74 : 84) + (hasTarget ? 14 : 0) + contactLines.length * 14;
        if (theme.headerBg) {
          ops.push(theme.headerBg);
          ops.push(`0 ${this.pageHeight - bannerHeight} ${this.pageWidth} ${bannerHeight} re f`);
        }
        ops.push(theme.accentBar);
        ops.push(`0 ${this.pageHeight - bannerHeight - 3} ${this.pageWidth} 3 re f`);

        let y = this.pageHeight - (this.theme.compact ? 28 : 34);
        ops.push(theme.headerText);
        ops.push(
          `BT ${this.boldFont} ${this.theme.compact ? 16 : 18} Tf ${this.marginX} ${y} Td (${pdfEscape(this.fullName.slice(0, 62))}) Tj ET`
        );
        if (this.headline) {
          y -= 17;
          ops.push(theme.headerSub);
          ops.push(
            `BT ${this.bodyFont} 9.8 Tf ${this.marginX} ${y} Td (${pdfEscape(this.headline.slice(0, 88))}) Tj ET`
          );
        }
        if (this.targetRoleLabel) {
          y -= 15;
          ops.push(theme.headerSub);
          ops.push(
            `BT ${this.boldFont} 8.8 Tf ${this.marginX} ${y} Td (${pdfEscape(this.targetRoleLabel.slice(0, 92))}) Tj ET`
          );
        }
        for (const contactLine of contactLines) {
          y -= 15;
          ops.push(theme.headerContact);
          const cFont = theme.monospaceContact ? this.monoFont : this.bodyFont;
          ops.push(
            `BT ${cFont} 8.2 Tf ${this.marginX} ${y} Td (${pdfEscape(contactLine)}) Tj ET`
          );
        }
        this.cursorY = this.pageHeight - bannerHeight - 22;
      } else if (theme.centeredHeader) {
        let y = this.pageHeight - 42;
        const cleanName = sanitizePdfText(this.fullName).slice(0, 62);
        ops.push(theme.headerText);
        ops.push(
          `BT ${this.boldFont} 19 Tf ${this.centeredX(cleanName, 19)} ${y} Td (${pdfEscape(cleanName)}) Tj ET`
        );
        if (this.headline) {
          y -= 17;
          const cleanHead = sanitizePdfText(this.headline).slice(0, 86);
          ops.push(theme.headerSub);
          ops.push(
            `BT ${this.bodyFont} 10 Tf ${this.centeredX(cleanHead, 10)} ${y} Td (${pdfEscape(cleanHead)}) Tj ET`
          );
        }
        if (this.targetRoleLabel) {
          y -= 15;
          const cleanRole = sanitizePdfText(this.targetRoleLabel).slice(0, 88);
          ops.push(theme.sectionText);
          ops.push(
            `BT ${this.boldFont} 9 Tf ${this.centeredX(cleanRole, 9)} ${y} Td (${pdfEscape(cleanRole)}) Tj ET`
          );
        }
        for (const contactLine of contactLines) {
          y -= 14;
          ops.push(theme.headerContact);
          ops.push(
            `BT ${this.bodyFont} 8.5 Tf ${this.centeredX(contactLine, 8.5)} ${y} Td (${pdfEscape(contactLine)}) Tj ET`
          );
        }
        y -= 10;
        ops.push(`${theme.ruleStroke} 1.0 w`);
        ops.push(`${this.marginX} ${y} m ${this.pageWidth - this.marginX} ${y} l S`);
        ops.push(`${theme.ruleStroke} 0.4 w`);
        ops.push(`${this.marginX} ${y - 3} m ${this.pageWidth - this.marginX} ${y - 3} l S`);
        this.cursorY = y - 18;
      } else {
        const bannerHeight = 86 + (this.targetRoleLabel ? 14 : 0) + contactLines.length * 14;
        if (theme.headerBg) {
          ops.push(theme.headerBg);
          ops.push(
            `14 ${this.pageHeight - bannerHeight} ${this.pageWidth - 14} ${bannerHeight} re f`
          );
        }
        let y = this.pageHeight - 36;
        ops.push(theme.headerText);
        ops.push(
          `BT ${this.boldFont} 18 Tf ${this.marginX} ${y} Td (${pdfEscape(this.fullName.slice(0, 62))}) Tj ET`
        );
        if (this.headline) {
          y -= 17;
          ops.push(theme.headerSub);
          ops.push(
            `BT ${this.bodyFont} 10 Tf ${this.marginX} ${y} Td (${pdfEscape(this.headline.slice(0, 88))}) Tj ET`
          );
        }
        if (this.targetRoleLabel) {
          y -= 15;
          ops.push(theme.sectionText);
          ops.push(
            `BT ${this.boldFont} 9 Tf ${this.marginX} ${y} Td (${pdfEscape(this.targetRoleLabel.slice(0, 92))}) Tj ET`
          );
        }
        for (const contactLine of contactLines) {
          y -= 14;
          ops.push(theme.headerContact);
          ops.push(
            `BT ${this.bodyFont} 8.5 Tf ${this.marginX} ${y} Td (${pdfEscape(contactLine)}) Tj ET`
          );
        }
        y -= 10;
        ops.push(`${theme.ruleStroke} 1.0 w`);
        ops.push(`${this.marginX} ${y} m ${this.pageWidth - this.marginX} ${y} l S`);
        this.cursorY = y - 18;
      }
    } else {
      if (theme.fullWidthHeader) {
        if (theme.headerBg) {
          ops.push(theme.headerBg);
          ops.push(`0 ${this.pageHeight - 34} ${this.pageWidth} 34 re f`);
        }
        ops.push(theme.headerText);
        ops.push(
          `BT ${this.boldFont} 9 Tf ${this.marginX} ${this.pageHeight - 22} Td (${pdfEscape(this.fullName.slice(0, 60))}${this.projectLabel ? `  |  ${pdfEscape(this.projectLabel.slice(0, 44))}` : ''}) Tj ET`
        );
        this.cursorY = this.pageHeight - 56;
      } else {
        ops.push(theme.mutedText);
        ops.push(
          `BT ${this.boldFont} 8.5 Tf ${this.marginX} ${this.pageHeight - 26} Td (${pdfEscape(this.fullName.slice(0, 60))}${this.projectLabel ? `  |  ${pdfEscape(this.projectLabel.slice(0, 44))}` : ''}) Tj ET`
        );
        ops.push(`${theme.ruleStroke} 0.6 w`);
        ops.push(
          `${this.marginX} ${this.pageHeight - 33} m ${this.pageWidth - this.marginX} ${this.pageHeight - 33} l S`
        );
        this.cursorY = this.pageHeight - 52;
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
    this.ensureSpace(this.compactOnePage ? 26 : 32);
    this.cursorY -= this.compactOnePage ? 4 : this.theme.compact ? 6 : 8;
    if (this.theme.sectionAccent) {
      this.currentPage.push(this.theme.accentBar);
      this.currentPage.push(`${this.marginX} ${this.cursorY - 2} 3 12 re f`);
    }
    const textX = this.theme.sectionAccent ? this.marginX + 9 : this.marginX;
    this.currentPage.push(this.theme.sectionText);
    this.currentPage.push(
      `BT ${this.boldFont} ${this.theme.compact || this.compactOnePage ? 10 : 11} Tf ${textX} ${this.cursorY} Td (${pdfEscape(title.toUpperCase())}) Tj ET`
    );
    this.cursorY -= this.compactOnePage ? 5.5 : 7;
    this.currentPage.push(`${this.theme.ruleStroke} 0.6 w`);
    this.currentPage.push(
      `${this.marginX} ${this.cursorY} m ${this.pageWidth - this.marginX} ${this.cursorY} l S`
    );
    this.cursorY -= this.compactOnePage ? 10.5 : this.theme.compact ? 12 : 14;
  }

  addRoleSubheading(title: string) {
    const lines = wrapText(stripInlineMarkdown(title), 78);
    this.ensureSpace(lines.length * (this.compactOnePage ? 12 : 14) + 5);
    this.cursorY -= this.compactOnePage ? 2 : 4;
    for (const line of lines) {
      this.currentPage.push(this.theme.sectionText);
      this.currentPage.push(
        `BT ${this.boldFont} ${this.compactOnePage ? 9.5 : 10} Tf ${this.marginX} ${this.cursorY} Td (${pdfEscape(line)}) Tj ET`
      );
      this.cursorY -= this.compactOnePage ? 12 : 13.5;
    }
    this.cursorY -= this.compactOnePage ? 1 : 2;
  }

  addBullet(text: string) {
    const clean = stripInlineMarkdown(text);
    if (!clean) return;
    const lines = wrapText(clean, this.wrapWidth - 4);
    const lineHeight = this.bodyLineHeight;
    for (let i = 0; i < lines.length; i++) {
      this.ensureSpace(lineHeight + 2);
      this.currentPage.push(this.theme.bodyText);
      const prefix = i === 0 ? '* ' : '  ';
      this.currentPage.push(
        `BT ${this.bodyFont} ${this.compactOnePage || this.theme.compact ? 9.0 : 9.5} Tf ${this.marginX + 8} ${this.cursorY} Td (${pdfEscape(prefix + lines[i])}) Tj ET`
      );
      this.cursorY -= lineHeight;
    }
    this.cursorY -= this.compactOnePage ? 1.2 : 2;
  }

  addParagraph(text: string, bold = false) {
    const clean = stripInlineMarkdown(text);
    if (!clean) return;
    const lines = wrapText(clean, this.wrapWidth);
    const lineHeight = this.bodyLineHeight;
    const font = bold ? this.boldFont : this.bodyFont;
    for (const line of lines) {
      if (!line) {
        this.cursorY -= this.compactOnePage ? 4 : 6;
        continue;
      }
      this.ensureSpace(lineHeight + 2);
      this.currentPage.push(this.theme.bodyText);
      this.currentPage.push(
        `BT ${font} ${this.compactOnePage || this.theme.compact ? 9.0 : 9.5} Tf ${this.marginX} ${this.cursorY} Td (${pdfEscape(line)}) Tj ET`
      );
      this.cursorY -= lineHeight;
    }
    this.cursorY -= this.compactOnePage ? 2 : 3.5;
  }

  addSpacer(px = 6) {
    this.cursorY -= this.compactOnePage ? Math.min(px, 2.5) : px;
  }

  buildBytes(): Uint8Array {
    const totalPages = this.pages.length;
    for (let i = 0; i < totalPages; i++) {
      const ops = this.pages[i];
      ops.push(`${this.theme.ruleStroke} 0.5 w`);
      ops.push(`${this.marginX} 38 m ${this.pageWidth - this.marginX} 38 l S`);
      ops.push(this.theme.mutedText);
      const defaultFooter =
        this.submissionHeader && this.projectLabel
          ? `${this.submissionHeader}  |  ${this.projectLabel}`
          : this.submissionHeader ||
            (this.projectLabel
              ? `ACES Intelligence  |  ${this.projectLabel}`
              : 'ACES Intelligence  |  Specialist Profile');
      const footerLeft = this.footerNote || defaultFooter;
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
    const fonts = ['Helvetica', 'Helvetica-Bold', 'Times-Roman', 'Times-Bold', 'Courier'];
    for (const [index, font] of fonts.entries()) {
      objects.push(`${index + 3} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /${font} /Encoding /WinAnsiEncoding >>\nendobj\n`);
    }

    let nextObj = 8;
    for (const pageOps of this.pages) {
      const pageNum = nextObj++;
      const contentNum = nextObj++;
      pageObjNums.push(pageNum);
      const streamData = pageOps.join('\n');
      objects.push(
        `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pageWidth} ${this.pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R /F5 7 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`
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

export function buildResumePdfBytes(payload: ResumePdfExportPayload): Uint8Array {
  const contactParts = [
    payload.email,
    payload.phone,
    payload.location,
    payload.domain,
    payload.linkedinUrl,
    payload.portfolioUrl,
  ]
    .map((x) => (x || '').trim())
    .filter(Boolean);

  const subHeader = (payload.submissionHeader || '').trim();
  const baseHeadline = (payload.headline || payload.domain || '').trim();
  const resolvedHeadline = subHeader
    ? baseHeadline && baseHeadline.toLowerCase() !== subHeader.toLowerCase()
      ? `${subHeader}  |  ${baseHeadline}`
      : subHeader
    : baseHeadline;

  const doc = new ResumePdfDoc({
    fullName: payload.fullName,
    headline: resolvedHeadline,
    targetRoleLabel: (payload.targetRoleLabel || '').trim(),
    contactLine: payload.contactLine ?? contactParts.join('  |  '),
    projectLabel: payload.projectLabel || '',
    submissionHeader: subHeader,
    compactOnePage: Boolean(payload.compactOnePage),
    footerNote: payload.footerNote || '',
    template: payload.designTemplate || 'cobalt_executive',
  });

  const lines = (payload.resumeMarkdown || '').replace(/\r\n/g, '\n').split('\n');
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
      if (h1Text.toLowerCase() !== (payload.fullName || '').trim().toLowerCase()) {
        doc.addRoleSubheading(h1Text);
      }
      continue;
    }
    if (line.startsWith('## ')) {
      doc.addSectionHeading(stripInlineMarkdown(line.slice(3)));
      continue;
    }
    if (line.startsWith('### ') || line.startsWith('# ')) {
      const heading = line.replace(/^#+\s+/, '');
      doc.addRoleSubheading(heading);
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
    doc.addParagraph(line, isStandaloneBold);
  }

  return doc.buildBytes();
}

export function downloadResumePdf(payload: ResumePdfExportPayload): string {
  const bytes = buildResumePdfBytes(payload);
  let filename = (payload.customFilename || '').trim();
  if (!filename) {
    const nameSlug =
      (payload.fullName || 'employee')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'employee';
    const projSlug = payload.projectLabel
      ? `-${payload.projectLabel
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 32)}`
      : '';
    const dateTag = new Date().toISOString().slice(0, 10);
    filename = `Resume-${nameSlug}${projSlug}-${dateTag}.pdf`;
  } else if (!filename.toLowerCase().endsWith('.pdf')) {
    filename = `${filename}.pdf`;
  }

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

export function createResumePdfBlobUrl(payload: ResumePdfExportPayload): string {
  const bytes = buildResumePdfBytes(payload);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  return URL.createObjectURL(blob);
}

export function openPdfPreviewTab(payload: ResumePdfExportPayload): void {
  const url = createResumePdfBlobUrl(payload);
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

export function openPrintableResume(payload: ResumePdfExportPayload): void {
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) return;

  const tpl = payload.designTemplate || 'cobalt_executive';
  const theme = PDF_THEMES[tpl] || PDF_THEMES.cobalt_executive;
  const contactBits = [
    payload.email,
    payload.phone,
    payload.location,
    payload.domain,
    payload.linkedinUrl,
    payload.portfolioUrl,
  ]
    .map((x) => (x || '').trim())
    .filter(Boolean);

  const fontStack =
    theme.serif
      ? 'Georgia, "Times New Roman", serif'
      : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  const bannerOverrides: Partial<Record<ResumeDesignTemplate, string>> = {
    aubergine_banded: 'background: #381a40; color: #fff7eb; border-bottom: 4px solid #b58036; padding: 22px 26px;',
    terracotta_sidebar: 'background: #faebe0; color: #4f2921; border-left: 8px solid #a34a33; padding: 20px 24px;',
    blue_centered: 'background: #fff; color: #143052; text-align: center; border-bottom: 4px double #82abcc; padding: 18px 4px;',
    olive_compact: 'background: #ebf0d9; color: #26361c; border-bottom: 4px solid #546633; padding: 16px 20px;',
    graphite_classic: 'background: #fff; color: #1c1c1c; border-bottom: 2px solid #9e9e9e; padding: 14px 4px;',
  };
  const bannerCss = bannerOverrides[tpl] ?? (
    tpl === 'slate_minimal'
      ? 'background: #ffffff; color: #0f172a; border-bottom: 2px solid #334155; padding: 14px 4px;'
      : tpl === 'editorial_serif'
        ? 'background: #ffffff; color: #181412; text-align: center; border-bottom: 3px double #78716c; padding: 14px 4px;'
        : tpl === 'emerald_modern'
          ? 'background: #f2fbf9; color: #0b3b36; border-left: 8px solid #0f766e; padding: 20px 24px; border-radius: 10px;'
          : tpl === 'charcoal_compact'
            ? 'background: #1e293b; color: #ffffff; border-bottom: 4px solid #475569; padding: 18px 22px; border-radius: 10px;'
            : 'background: #0a1430; color: #fff; border-bottom: 4px solid #1548ed; padding: 22px 26px; border-radius: 12px;');

  const h2Color = bannerOverrides[tpl]
    ? `rgb(${theme.sectionText.split(' ').slice(0, 3).map((channel) => Math.round(Number(channel) * 255)).join(' ')})`
    : tpl === 'emerald_modern'
      ? '#0f766e'
      : tpl === 'charcoal_compact'
        ? '#334155'
        : tpl === 'editorial_serif'
          ? '#57534e'
          : tpl === 'slate_minimal'
            ? '#1e293b'
            : '#1548ed';

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(payload.fullName)} — Resume${payload.projectLabel ? ` (${escapeHtml(payload.projectLabel)})` : ''}</title>
<style>
  body { font-family: ${fontStack}; color: #0a1430; margin: 0; padding: 30px; line-height: ${theme.compact ? '1.42' : '1.55'}; max-width: 820px; margin-inline: auto; }
  .banner { ${bannerCss} margin-bottom: 20px; }
  .banner h1 { margin: 0 0 4px; font-size: 24px; letter-spacing: -0.02em; }
  .banner .headline { font-size: 13.5px; opacity: 0.88; margin-bottom: 6px; }
  .banner .target-role { font-size: 12px; font-weight: 700; letter-spacing: 0.03em; margin-bottom: 6px; opacity: 0.95; }
  .banner .contact { font-size: 11.8px; opacity: 0.82; font-family: ${theme.monospaceContact ? 'ui-monospace, monospace' : 'inherit'}; word-break: break-word; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.08em; color: ${h2Color}; border-bottom: 1px solid #dce3f2; padding-bottom: 4px; margin: 18px 0 8px; }
  h3 { font-size: 14.5px; color: #0a1430; margin: 12px 0 4px; }
  .doc-title { font-size: 15px; font-weight: 700; color: #0a1430; margin: 6px 0; }
  p { font-size: 13.2px; margin: 4px 0 8px; color: #1d2b4f; }
  ul { margin: 4px 0 10px; padding-left: 20px; }
  li { font-size: 13.2px; margin-bottom: 4px; color: #1d2b4f; }
  .toolbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="toolbar no-print">
    <span style="font-size:12px;color:#5a6680;">${payload.projectLabel ? `Tailored for: <strong>${escapeHtml(payload.projectLabel)}</strong>` : 'Master Resume'}</span>
    <button onclick="window.print()" style="background:#1548ed;color:#fff;border:0;padding:8px 16px;border-radius:999px;font-weight:700;cursor:pointer;">Print / Save as PDF</button>
  </div>
  <div class="banner">
    <h1>${escapeHtml(payload.fullName)}</h1>
    ${(() => {
      const sub = (payload.submissionHeader || '').trim();
      const head = (payload.headline || '').trim();
      const line = sub
        ? head && head.toLowerCase() !== sub.toLowerCase()
          ? `${sub}  ·  ${head}`
          : sub
        : head;
      return line ? `<div class="headline">${escapeHtml(line)}</div>` : '';
    })()}
    ${payload.targetRoleLabel ? `<div class="target-role">${escapeHtml(payload.targetRoleLabel)}</div>` : ''}
    ${contactBits.length > 0 ? `<div class="contact">${escapeHtml(contactBits.join('  ·  '))}</div>` : ''}
  </div>
  <div class="content">
    ${renderMarkdownAsHtml(payload.resumeMarkdown)}
  </div>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
