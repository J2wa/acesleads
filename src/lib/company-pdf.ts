import { CHANNEL_LABEL_MAP, SERVICE_LINE_MAP, STAGE_LABEL_MAP } from './constants';
import { extractCompanyReachOptions } from './contact-utils';
import type {
  Company,
  CompanyIntelProfile,
  Contact,
  Opportunity,
  OutreachLog,
  TeamMember,
} from './types';

export interface ResearchChecklistItem {
  id: string;
  label: string;
  detail: string;
  done: boolean;
}

export interface ResearchReadiness {
  score: number; // 0-100
  completedCount: number;
  totalCount: number;
  isWellResearched: boolean;
  label: string;
  items: ResearchChecklistItem[];
}

export function computeCompanyResearchReadiness(
  company: Company,
  companyContacts: Contact[],
  intel: CompanyIntelProfile | null | undefined,
  companyOpps: Opportunity[],
  companyLogs: OutreachLog[]
): ResearchReadiness {
  const reach = extractCompanyReachOptions(company, companyContacts);

  const hasOverview = Boolean(
    (company.website || company.domain) &&
      (company.buying_signal?.trim() || company.proposed_pitch?.trim() || company.industry?.trim())
  );
  const hasReach =
    reach.contactEmails.length > 0 ||
    reach.contactForms.length > 0 ||
    reach.linkedinOptions.length > 0 ||
    reach.otherChannels.length > 0;
  const hasFitCheck = Boolean(intel?.fit_check?.data);
  const hasLeadScore = Boolean(intel?.lead_score?.data);
  const hasDeepOrCoach = Boolean(
    intel?.deep_research?.report || (intel?.deal_coach_notes && intel.deal_coach_notes.length > 0)
  );
  const hasActionPlan = Boolean(
    intel?.sequence?.data ||
      companyLogs.length > 0 ||
      companyOpps.some((o) => Boolean(o.next_action?.trim()))
  );

  const items: ResearchChecklistItem[] = [
    {
      id: 'overview',
      label: 'Company Profile & Signal',
      detail: hasOverview
        ? 'Website, area of work, and buying signal or pitch saved'
        : 'Add website, industry, buying signal, or proposed pitch',
      done: hasOverview,
    },
    {
      id: 'contacts',
      label: 'Contact Emails / Methods',
      detail: hasReach
        ? `${reach.contactEmails.length} email(s), ${reach.contactForms.length} form(s), ${reach.linkedinOptions.length} LinkedIn`
        : 'Run AI Contact Finder or add at least one email/form/LinkedIn',
      done: hasReach,
    },
    {
      id: 'fit_check',
      label: 'ACES Fit Check Saved',
      detail: hasFitCheck
        ? `Saved ${new Date(intel!.fit_check!.saved_at).toLocaleDateString()}`
        : 'Run Fit Check and save verdict + citations',
      done: hasFitCheck,
    },
    {
      id: 'lead_score',
      label: 'Calibrated Lead Score',
      detail: hasLeadScore
        ? `${intel!.lead_score!.data.recommended_priority} · ${intel!.lead_score!.data.outreach_readiness.normalized_score}/100`
        : 'Run Gemini Decision 1 Lead Scorer and save to profile',
      done: hasLeadScore,
    },
    {
      id: 'deep_research',
      label: 'Deep Research or Deal Coach',
      detail: hasDeepOrCoach
        ? [
            intel?.deep_research?.report ? 'Dossier saved' : '',
            intel?.deal_coach_notes?.length
              ? `${intel.deal_coach_notes.length} coach note(s)`
              : '',
          ]
            .filter(Boolean)
            .join(' · ')
        : 'Save a Deep Research dossier or Deal Coach note',
      done: hasDeepOrCoach,
    },
    {
      id: 'action_plan',
      label: 'Outreach / Sequence Ready',
      detail: hasActionPlan
        ? `${companyLogs.length} logged touch(es)${intel?.sequence ? ' · 4-touch cadence saved' : ''}`
        : 'Generate a 4-touch sequence or log outreach / next step',
      done: hasActionPlan,
    },
  ];

  const completedCount = items.filter((i) => i.done).length;
  const totalCount = items.length;
  const score = Math.round((completedCount / totalCount) * 100);
  const isWellResearched = completedCount >= 4 || (hasOverview && hasReach && hasFitCheck);

  const label =
    score >= 83
      ? 'Research Complete — Ready for PDF Export'
      : isWellResearched
        ? 'Well Researched — Ready for PDF Export'
        : score >= 33
          ? 'Research In Progress'
          : 'Needs Research';

  return {
    score,
    completedCount,
    totalCount,
    isWellResearched,
    label,
    items,
  };
}

// ============================================================================
// Pure-TypeScript Multi-Page PDF 1.4 Generator (Zero External Dependencies)
// Produces a real downloadable .pdf file directly in the browser!
// ============================================================================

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

class SimplePdfDoc {
  private pages: string[][] = [];
  private cursorY = 740;
  private readonly pageWidth = 612; // US Letter 8.5 in
  private readonly pageHeight = 792; // US Letter 11 in
  private readonly marginX = 48;
  private readonly bottomMargin = 54;
  private readonly headerTitle: string;
  private readonly exportedLabel: string;

  constructor(headerTitle: string, exportedLabel: string) {
    this.headerTitle = headerTitle;
    this.exportedLabel = exportedLabel;
    this.startNewPage(true);
  }

  private get currentPage(): string[] {
    return this.pages[this.pages.length - 1];
  }

  private startNewPage(isFirst: boolean) {
    const ops: string[] = [];
    if (isFirst) {
      // Royal Cobalt ACES top banner
      ops.push('0.082 0.282 0.929 rg');
      ops.push(`0 ${this.pageHeight - 88} ${this.pageWidth} 88 re f`);
      ops.push('1 1 1 rg');
      ops.push('BT /F2 9 Tf 48 762 Td (ACES INTELLIGENCE  |  COMPANY RESEARCH PROFILE) Tj ET');
      ops.push(
        `BT /F2 19 Tf 48 736 Td (${pdfEscape(this.headerTitle.slice(0, 62))}) Tj ET`
      );
      ops.push(
        `BT /F1 9 Tf 48 718 Td (${pdfEscape(this.exportedLabel)}) Tj ET`
      );
      this.cursorY = 682;
    } else {
      ops.push('0.082 0.282 0.929 rg');
      ops.push(`0 ${this.pageHeight - 36} ${this.pageWidth} 36 re f`);
      ops.push('1 1 1 rg');
      ops.push(
        `BT /F2 9 Tf 48 769 Td (ACES INTELLIGENCE  |  ${pdfEscape(this.headerTitle.slice(0, 56))}) Tj ET`
      );
      this.cursorY = 734;
    }
    this.pages.push(ops);
  }

  private ensureSpace(neededHeight: number) {
    if (this.cursorY - neededHeight < this.bottomMargin) {
      this.startNewPage(false);
    }
  }

  addSectionHeader(title: string, subtitle?: string) {
    this.ensureSpace(subtitle ? 40 : 28);
    this.cursorY -= 8;
    // Accent bar + heading
    this.currentPage.push('0.082 0.282 0.929 rg');
    this.currentPage.push(`${this.marginX} ${this.cursorY - 2} 4 14 re f`);
    this.currentPage.push('0.04 0.08 0.19 rg');
    this.currentPage.push(
      `BT /F2 12 Tf ${this.marginX + 10} ${this.cursorY} Td (${pdfEscape(title)}) Tj ET`
    );
    if (subtitle) {
      this.currentPage.push('0.36 0.42 0.52 rg');
      this.currentPage.push(
        `BT /F1 8.5 Tf ${this.marginX + 10} ${this.cursorY - 12} Td (${pdfEscape(subtitle)}) Tj ET`
      );
      this.cursorY -= 12;
    }
    this.cursorY -= 8;
    this.currentPage.push('0.84 0.88 0.94 RG 0.6 w');
    this.currentPage.push(
      `${this.marginX} ${this.cursorY} m ${this.pageWidth - this.marginX} ${this.cursorY} l S`
    );
    this.cursorY -= 14;
  }

  addKeyValue(label: string, value: string) {
    if (!value?.trim()) return;
    const lines = wrapText(value, 74);
    this.ensureSpace(Math.max(15, lines.length * 13 + 3));
    this.currentPage.push('0.35 0.40 0.50 rg');
    this.currentPage.push(
      `BT /F2 9 Tf ${this.marginX} ${this.cursorY} Td (${pdfEscape(label)}:) Tj ET`
    );
    this.currentPage.push('0.08 0.12 0.24 rg');
    for (let i = 0; i < lines.length; i++) {
      const y = this.cursorY - i * 13;
      this.currentPage.push(
        `BT /F1 9.5 Tf ${this.marginX + 115} ${y} Td (${pdfEscape(lines[i])}) Tj ET`
      );
    }
    this.cursorY -= lines.length * 13 + 4;
  }

  addParagraph(text: string, options?: { bold?: boolean; muted?: boolean; fontSize?: number }) {
    if (!text?.trim()) return;
    const fontSize = options?.fontSize || 9.5;
    const font = options?.bold ? '/F2' : '/F1';
    const maxChars = Math.floor((this.pageWidth - this.marginX * 2) / (fontSize * 0.53));
    const lines = wrapText(text, maxChars);
    const lineHeight = fontSize + 4;

    for (const line of lines) {
      if (!line) {
        this.cursorY -= Math.round(lineHeight * 0.6);
        continue;
      }
      this.ensureSpace(lineHeight + 2);
      this.currentPage.push(options?.muted ? '0.35 0.40 0.50 rg' : '0.08 0.12 0.24 rg');
      this.currentPage.push(
        `BT ${font} ${fontSize} Tf ${this.marginX} ${this.cursorY} Td (${pdfEscape(line)}) Tj ET`
      );
      this.cursorY -= lineHeight;
    }
    this.cursorY -= 4;
  }

  addBullet(text: string) {
    if (!text?.trim()) return;
    const lines = wrapText(text, 86);
    const lineHeight = 13.5;
    for (let i = 0; i < lines.length; i++) {
      this.ensureSpace(lineHeight + 2);
      this.currentPage.push('0.08 0.12 0.24 rg');
      const prefix = i === 0 ? '* ' : '  ';
      this.currentPage.push(
        `BT /F1 9.5 Tf ${this.marginX + 8} ${this.cursorY} Td (${pdfEscape(prefix + lines[i])}) Tj ET`
      );
      this.cursorY -= lineHeight;
    }
    this.cursorY -= 2;
  }

  addSpacer(px = 6) {
    this.cursorY -= px;
  }

  buildBytes(): Uint8Array {
    // Add page footers with page numbers
    const totalPages = this.pages.length;
    for (let i = 0; i < totalPages; i++) {
      const ops = this.pages[i];
      ops.push('0.84 0.88 0.94 RG 0.5 w');
      ops.push(`${this.marginX} 38 m ${this.pageWidth - this.marginX} 38 l S`);
      ops.push('0.43 0.49 0.60 rg');
      ops.push(
        `BT /F1 8 Tf ${this.marginX} 24 Td (ACES Intelligence CRM  |  acesintelligence.xyz) Tj ET`
      );
      ops.push(
        `BT /F1 8 Tf ${this.pageWidth - 98} 24 Td (Page ${i + 1} of ${totalPages}) Tj ET`
      );
    }

    // Build PDF object table:
    // 1: Catalog, 2: Pages, 3: Helvetica (/F1), 4: Helvetica-Bold (/F2), then pairs of (Page, ContentStream)
    const objects: string[] = [];
    const pageObjNums: number[] = [];

    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push(''); // placeholder for obj 2 (/Pages)
    objects.push(
      '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
    );
    objects.push(
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n'
    );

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

export interface CompanyProfileExportPayload {
  company: Company;
  contacts: Contact[];
  opportunities: Opportunity[];
  outreachLogs: OutreachLog[];
  intel?: CompanyIntelProfile | null;
  owner?: TeamMember | null;
  exportedBy?: string;
}

export function buildCompanyProfilePdfBytes(payload: CompanyProfileExportPayload): Uint8Array {
  const { company, contacts, opportunities, outreachLogs, intel, owner, exportedBy } = payload;
  const readiness = computeCompanyResearchReadiness(
    company,
    contacts,
    intel,
    opportunities,
    outreachLogs
  );
  const reach = extractCompanyReachOptions(company, contacts);
  const exportDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const doc = new SimplePdfDoc(
    company.name,
    `Exported ${exportDate}${exportedBy ? ` by ${exportedBy}` : ''}  |  Research Readiness: ${readiness.score}% (${readiness.completedCount}/${readiness.totalCount})`
  );

  // 1. Company Overview
  doc.addSectionHeader('1. Company Overview & Lead Profile');
  doc.addKeyValue('Company Name', company.name);
  doc.addKeyValue('Website / Domain', company.website || company.domain || 'Not listed');
  doc.addKeyValue('Industry', company.industry || 'Not specified');
  doc.addKeyValue('Region / Size', [company.region, company.company_size].filter(Boolean).join(' | ') || 'Not specified');
  doc.addKeyValue('Priority / Fit Tier', [company.priority || 'Unset', company.fit_tier].filter(Boolean).join(' | '));
  doc.addKeyValue(
    'Service Fit',
    (company.service_fit || []).map((s) => SERVICE_LINE_MAP[s]?.label || s).join(', ') || 'None'
  );
  doc.addKeyValue(
    'Recent Funding',
    [company.recent_funding, company.funding_date].filter(Boolean).join(' · ')
  );
  doc.addKeyValue('Lead Source', [company.source, company.source_url].filter(Boolean).join(' — '));
  doc.addKeyValue('Account Owner', owner ? `${owner.full_name} (${owner.email})` : 'Unassigned');
  doc.addSpacer(4);
  if (company.buying_signal) {
    doc.addParagraph('Buying Signal / Verified Need:', { bold: true });
    doc.addParagraph(company.buying_signal);
  }
  if (company.proposed_pitch) {
    doc.addParagraph('Proposed ACES Pitch:', { bold: true });
    doc.addParagraph(company.proposed_pitch);
  }
  if (company.source_post_title || company.source_post_excerpt) {
    doc.addParagraph('Source Post / Evidence:', { bold: true });
    if (company.source_post_title) doc.addParagraph(`Title: ${company.source_post_title}`);
    if (company.source_post_excerpt) doc.addParagraph(company.source_post_excerpt);
  }

  // 2. Saved Fit Check
  if (intel?.fit_check?.data) {
    const fc = intel.fit_check.data;
    const prob = Math.round(Math.max(0, Math.min(1, fc.can_aces_help_probability)) * 100);
    const serviceLabel =
      fc.recommended_service_line !== 'none'
        ? SERVICE_LINE_MAP[fc.recommended_service_line]?.label || fc.recommended_service_line
        : 'No strong ACES service fit';
    doc.addSectionHeader(
      '2. Saved ACES Fit Check',
      `Saved ${new Date(intel.fit_check.saved_at).toLocaleString()}${intel.fit_check.saved_by ? ` by ${intel.fit_check.saved_by}` : ''} | Model: ${fc.decision_model}`
    );
    doc.addKeyValue('Verdict', `${fc.verdict.toUpperCase()} (${prob}% fit probability)`);
    doc.addKeyValue('Recommended Offer', serviceLabel);
    doc.addParagraph('Honest Assessment:', { bold: true });
    doc.addParagraph(fc.honest_assessment);
    if (fc.company_summary) {
      doc.addParagraph('Company Summary:', { bold: true });
      doc.addParagraph(fc.company_summary);
    }
    if (fc.what_they_need.length > 0) {
      doc.addParagraph('What They Actually Need:', { bold: true });
      for (const item of fc.what_they_need) doc.addBullet(item);
    }
    if (fc.what_we_can_offer.length > 0) {
      doc.addParagraph('What ACES Can Offer:', { bold: true });
      for (const item of fc.what_we_can_offer) doc.addBullet(item);
    }
    if (fc.recommended_pilot_offer) {
      doc.addParagraph('Recommended Pilot:', { bold: true });
      doc.addParagraph(fc.recommended_pilot_offer);
    }
    if (fc.citations.length > 0) {
      doc.addParagraph('Verified Citations:', { bold: true });
      for (const c of fc.citations.slice(0, 6)) {
        doc.addBullet(`${c.title} — ${c.url}`);
      }
    }
  }

  // 3. Saved Calibrated Lead Score
  if (intel?.lead_score?.data) {
    const sc = intel.lead_score.data;
    doc.addSectionHeader(
      '3. Calibrated Lead Score (Gemini Decision 1)',
      `Saved ${new Date(intel.lead_score.saved_at).toLocaleString()}${intel.lead_score.saved_by ? ` by ${intel.lead_score.saved_by}` : ''}`
    );
    doc.addKeyValue(
      'Readiness Score',
      `${sc.outreach_readiness.normalized_score}/100 | Priority: ${sc.recommended_priority} | Fit Tier: ${sc.recommended_fit_tier}`
    );
    doc.addKeyValue(
      'Triage Verdict',
      `${sc.triage_verdict} | Immediate Outreach P(yes): ${Math.round(sc.worth_immediate_outreach.probability * 100)}%`
    );
    if (sc.triage_summary) doc.addParagraph(sc.triage_summary);
    if (sc.service_fit_scores?.length > 0) {
      doc.addParagraph('Calibrated Service Line Fit:', { bold: true });
      for (const sf of sc.service_fit_scores) {
        const meta = SERVICE_LINE_MAP[sf.service_line];
        doc.addBullet(
          `${meta?.label || sf.service_line}: ${Math.round(sf.probability * 100)}%${sf.recommended ? ' (Recommended)' : ''}`
        );
      }
    }
  }

  // 4. Contacts, Emails & Reach Methods
  doc.addSectionHeader('4. Verified Contacts, Emails & Outreach Methods');
  if (reach.contactEmails.length > 0) {
    doc.addParagraph('Saved Contact Emails:', { bold: true });
    for (const em of reach.contactEmails) {
      doc.addBullet(
        `${em.email}${em.name ? ` — ${em.name}` : ''}${em.role ? ` (${em.role})` : ''}`
      );
    }
  }
  if (reach.contactForms.length > 0) {
    doc.addParagraph('Saved Contact Forms / Portals:', { bold: true });
    for (const f of reach.contactForms) {
      doc.addBullet(`${f.label}: ${f.url}`);
    }
  }
  if (reach.linkedinOptions.length > 0) {
    doc.addParagraph('LinkedIn Profiles:', { bold: true });
    for (const li of reach.linkedinOptions) {
      doc.addBullet(`${li.name}${li.role ? ` (${li.role})` : ''}: ${li.url}`);
    }
  }
  if (reach.otherChannels.length > 0) {
    doc.addParagraph('Phone / WhatsApp / Social Channels:', { bold: true });
    for (const ch of reach.otherChannels) {
      doc.addBullet(`${ch.label}: ${ch.value}`);
    }
  }
  if (intel?.contact_search?.data?.recommended_route) {
    doc.addParagraph(
      `AI Contact Finder Recommended Route (saved ${new Date(intel.contact_search.saved_at).toLocaleDateString()}):`,
      { bold: true }
    );
    doc.addParagraph(intel.contact_search.data.recommended_route);
  }

  // 5. Deep Research Account Dossier
  if (intel?.deep_research?.report) {
    doc.addSectionHeader(
      '5. Deep Research Account Dossier',
      `Saved ${new Date(intel.deep_research.saved_at).toLocaleString()}${intel.deep_research.saved_by ? ` by ${intel.deep_research.saved_by}` : ''}`
    );
    if (intel.deep_research.buying_signal_summary) {
      doc.addParagraph('Extracted Buying Signal:', { bold: true });
      doc.addParagraph(intel.deep_research.buying_signal_summary);
    }
    doc.addParagraph(intel.deep_research.report);
  }

  // 6. Deal Coach Notes
  if (intel?.deal_coach_notes && intel.deal_coach_notes.length > 0) {
    doc.addSectionHeader('6. Saved Deal Coach Notes');
    for (const note of intel.deal_coach_notes) {
      doc.addParagraph(
        `Q (${new Date(note.saved_at).toLocaleDateString()}): ${note.prompt}`,
        { bold: true }
      );
      doc.addParagraph(note.response);
    }
  }

  // 7. Follow-Up Sequence
  if (intel?.sequence?.data?.touches?.length) {
    doc.addSectionHeader(
      '7. Saved 4-Touch Follow-Up Sequence',
      `Saved ${new Date(intel.sequence.saved_at).toLocaleDateString()}`
    );
    for (const touch of intel.sequence.data.touches) {
      doc.addParagraph(
        `Step ${touch.step} (${touch.label} · Day ${touch.day_offset}): ${touch.subject}`,
        { bold: true }
      );
      doc.addParagraph(touch.body);
    }
  }

  // 8. Opportunities & Outreach Timeline
  if (opportunities.length > 0 || outreachLogs.length > 0) {
    doc.addSectionHeader('8. Pipeline Opportunities & Outreach History');
    for (const opp of opportunities) {
      doc.addBullet(
        `Opportunity: ${opp.title} | Stage: ${STAGE_LABEL_MAP[opp.stage]} | Est. Value: $${opp.estimated_value.toLocaleString()} | Next: ${opp.next_action || 'None'}`
      );
    }
    for (const log of outreachLogs.slice(0, 10)) {
      doc.addBullet(
        `${log.sent_at.slice(0, 10)} [${CHANNEL_LABEL_MAP[log.channel]}] ${log.subject || log.pitch_summary} — Status: ${log.reply_status}${log.outcome ? ` (${log.outcome})` : ''}`
      );
    }
  }

  if (company.notes?.trim()) {
    doc.addSectionHeader('9. Internal Research Notes');
    doc.addParagraph(company.notes);
  }

  return doc.buildBytes();
}

export function downloadCompanyProfilePdf(payload: CompanyProfileExportPayload): string {
  const bytes = buildCompanyProfilePdfBytes(payload);
  const slug =
    payload.company.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'company';
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename = `ACES-Company-Profile-${slug}-${dateTag}.pdf`;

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

export function openPrintableCompanyProfile(payload: CompanyProfileExportPayload): void {
  const { company, contacts, opportunities, outreachLogs, intel, owner, exportedBy } = payload;
  const readiness = computeCompanyResearchReadiness(
    company,
    contacts,
    intel,
    opportunities,
    outreachLogs
  );
  const reach = extractCompanyReachOptions(company, contacts);
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) return;

  const fc = intel?.fit_check?.data;
  const sc = intel?.lead_score?.data;

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>ACES Company Profile — ${escapeHtml(company.name)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0a1430; margin: 0; padding: 28px; line-height: 1.55; }
  .banner { background: #1548ed; color: #fff; padding: 22px 26px; border-radius: 12px; margin-bottom: 20px; }
  .banner small { font-family: ui-monospace, monospace; letter-spacing: .12em; text-transform: uppercase; opacity: .88; font-size: 11px; }
  .banner h1 { margin: 6px 0 4px; font-size: 24px; }
  .section { border: 1px solid #dce3f2; border-radius: 10px; padding: 16px 18px; margin-bottom: 16px; page-break-inside: avoid; }
  .section h2 { margin: 0 0 10px; font-size: 15px; color: #1548ed; border-bottom: 1px solid #e6ecf8; padding-bottom: 6px; }
  .meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 18px; font-size: 13px; }
  .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; background: #e8eeff; color: #1548ed; margin-right: 6px; }
  .pill-ok { background: #eaf7f1; color: #0f9d6b; }
  .pill-warn { background: #fef6e7; color: #b8730a; }
  .pill-danger { background: #fdecee; color: #c82d46; }
  ul { margin: 6px 0 10px; padding-left: 20px; font-size: 13px; }
  pre { white-space: pre-wrap; font-family: inherit; font-size: 13px; background: #f6f8fc; padding: 12px; border-radius: 8px; border: 1px solid #e3e9f5; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom: 14px; text-align: right;">
    <button onclick="window.print()" style="background:#1548ed;color:#fff;border:0;padding:8px 16px;border-radius:8px;font-weight:700;cursor:pointer;">Print / Save as PDF</button>
  </div>
  <div class="banner">
    <small>ACES INTELLIGENCE · COMPANY RESEARCH PROFILE</small>
    <h1>${escapeHtml(company.name)}</h1>
    <div style="font-size:12.5px;opacity:.92;">Exported ${escapeHtml(new Date().toLocaleDateString())}${exportedBy ? ` by ${escapeHtml(exportedBy)}` : ''} · Research Readiness: ${readiness.score}% (${readiness.completedCount}/${readiness.totalCount})</div>
  </div>

  <div class="section">
    <h2>Company Overview</h2>
    <div class="meta-grid">
      <div><strong>Website:</strong> ${escapeHtml(company.website || company.domain || '—')}</div>
      <div><strong>Industry:</strong> ${escapeHtml(company.industry || '—')}</div>
      <div><strong>Region / Size:</strong> ${escapeHtml([company.region, company.company_size].filter(Boolean).join(' · ') || '—')}</div>
      <div><strong>Funding:</strong> ${escapeHtml([company.recent_funding, company.funding_date].filter(Boolean).join(' · ') || '—')}</div>
      <div><strong>Priority / Fit:</strong> ${escapeHtml([company.priority || 'Unset', company.fit_tier].join(' · '))}</div>
      <div><strong>Account Owner:</strong> ${escapeHtml(owner?.full_name || 'Unassigned')}</div>
    </div>
    ${company.buying_signal ? `<p style="font-size:13px;margin:10px 0 0;"><strong>Buying Signal:</strong> ${escapeHtml(company.buying_signal)}</p>` : ''}
    ${company.proposed_pitch ? `<p style="font-size:13px;margin:6px 0 0;"><strong>Proposed ACES Pitch:</strong> ${escapeHtml(company.proposed_pitch)}</p>` : ''}
  </div>

  ${
    fc
      ? `<div class="section">
    <h2>Saved ACES Fit Check (${escapeHtml(new Date(intel!.fit_check!.saved_at).toLocaleString())})</h2>
    <div style="margin-bottom:8px;">
      <span class="pill ${fc.verdict === 'approach' ? 'pill-ok' : fc.verdict === 'skip' ? 'pill-danger' : 'pill-warn'}">${escapeHtml(fc.verdict.toUpperCase())} · ${Math.round(fc.can_aces_help_probability * 100)}% fit</span>
      ${fc.recommended_service_line !== 'none' ? `<span class="pill">${escapeHtml(SERVICE_LINE_MAP[fc.recommended_service_line]?.label || fc.recommended_service_line)}</span>` : ''}
    </div>
    <p style="font-size:13.5px;font-weight:600;margin:6px 0;">${escapeHtml(fc.honest_assessment)}</p>
    <p style="font-size:13px;color:#5a6680;margin:4px 0 10px;">${escapeHtml(fc.company_summary)}</p>
    ${fc.what_they_need.length ? `<strong style="font-size:12.5px;">What They Need:</strong><ul>${fc.what_they_need.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
    ${fc.what_we_can_offer.length ? `<strong style="font-size:12.5px;">What ACES Can Offer:</strong><ul>${fc.what_we_can_offer.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
    ${fc.recommended_pilot_offer ? `<p style="font-size:13px;"><strong>Recommended Pilot:</strong> ${escapeHtml(fc.recommended_pilot_offer)}</p>` : ''}
  </div>`
      : ''
  }

  ${
    sc
      ? `<div class="section">
    <h2>Calibrated Lead Score (${escapeHtml(new Date(intel!.lead_score!.saved_at).toLocaleString())})</h2>
    <span class="pill">${escapeHtml(sc.recommended_priority)}</span>
    <span class="pill pill-ok">${sc.outreach_readiness.normalized_score}/100 Readiness</span>
    <p style="font-size:13px;">${escapeHtml(sc.triage_summary)}</p>
    ${sc.service_fit_scores?.length ? `<ul>${sc.service_fit_scores.map((sf) => `<li><strong>${escapeHtml(SERVICE_LINE_MAP[sf.service_line]?.label || sf.service_line)}:</strong> ${Math.round(sf.probability * 100)}%${sf.recommended ? ' (Recommended)' : ''}</li>`).join('')}</ul>` : ''}
  </div>`
      : ''
  }

  <div class="section">
    <h2>Saved Contacts, Emails &amp; Channels</h2>
    <ul>
      ${reach.contactEmails.map((em) => `<li><strong>Email:</strong> ${escapeHtml(em.email)} ${em.name ? `(${escapeHtml(em.name)})` : ''}</li>`).join('')}
      ${reach.contactForms.map((f) => `<li><strong>${escapeHtml(f.label)}:</strong> ${escapeHtml(f.url)}</li>`).join('')}
      ${reach.linkedinOptions.map((l) => `<li><strong>LinkedIn (${escapeHtml(l.name)}):</strong> ${escapeHtml(l.url)}</li>`).join('')}
      ${reach.otherChannels.map((c) => `<li><strong>${escapeHtml(c.label)}:</strong> ${escapeHtml(c.value)}</li>`).join('')}
    </ul>
  </div>

  ${
    intel?.deep_research?.report
      ? `<div class="section">
    <h2>Deep Research Account Dossier (${escapeHtml(new Date(intel.deep_research.saved_at).toLocaleString())})</h2>
    <pre>${escapeHtml(intel.deep_research.report)}</pre>
  </div>`
      : ''
  }

  ${
    intel?.deal_coach_notes?.length
      ? `<div class="section">
    <h2>Saved Deal Coach Notes</h2>
    ${intel.deal_coach_notes.map((n) => `<p style="font-size:13px;"><strong>${escapeHtml(n.prompt)}</strong> (${escapeHtml(new Date(n.saved_at).toLocaleDateString())})</p><pre>${escapeHtml(n.response)}</pre>`).join('')}
  </div>`
      : ''
  }

  ${company.notes?.trim() ? `<div class="section"><h2>Internal Notes</h2><pre>${escapeHtml(company.notes)}</pre></div>` : ''}
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
