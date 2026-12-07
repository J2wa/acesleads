import type { OutreachChannel } from './types';

export const ACES_WEBSITE_URL = 'https://acesintelligence.xyz';
export const ACES_WEBSITE_DISPLAY = 'acesintelligence.xyz';

export interface EmailFooterInfo {
  senderName: string;
  senderTitle?: string;
  senderCompany?: string;
  companyName?: string;
  websiteUrl?: string;
  websiteDisplay?: string;
  extraLine?: string;
  includeWebsiteLink?: boolean;
}

export interface DeliverabilityWarning {
  id: 'multiple_recipients' | 'role_recipients' | 'role_sender' | 'html_logo_footer';
  severity: 'high' | 'medium';
  title: string;
  detail: string;
  emails?: string[];
}

const ROLE_INBOX_EXACT = new Set([
  'info',
  'contact',
  'contacts',
  'hello',
  'hi',
  'hey',
  'press',
  'media',
  'pr',
  'careers',
  'career',
  'jobs',
  'hiring',
  'hr',
  'recruiting',
  'recruitment',
  'support',
  'help',
  'helpdesk',
  'sales',
  'marketing',
  'partners',
  'partnership',
  'partnerships',
  'team',
  'admin',
  'office',
  'general',
  'inquiries',
  'inquiry',
  'enquiries',
  'enquiry',
  'business',
  'billing',
  'legal',
  'security',
  'privacy',
  'abuse',
  'noreply',
  'no-reply',
  'feedback',
  'openapi',
  'dev',
  'developers',
  'ops',
  'operations',
  'service',
  'customerservice',
  'mail',
  'inbox',
]);

const ROLE_INBOX_SEGMENTS = new Set([
  'info',
  'contact',
  'press',
  'media',
  'careers',
  'jobs',
  'hiring',
  'recruiting',
  'support',
  'helpdesk',
  'sales',
  'partners',
  'partnerships',
  'inquiries',
  'inquiry',
  'enquiries',
  'enquiry',
  'noreply',
  'billing',
  'admin',
  'security',
  'abuse',
  'office',
  'team',
]);

export function isRoleInboxEmail(email: string): boolean {
  const cleaned = (email || '').trim().toLowerCase();
  const atIdx = cleaned.indexOf('@');
  if (atIdx <= 0) return false;
  const local = cleaned.slice(0, atIdx).replace(/\+.*$/, '');
  if (!local) return false;
  if (ROLE_INBOX_EXACT.has(local)) return true;
  const segments = local.split(/[._-]+/).filter(Boolean);
  if (segments.length > 1 && segments.some((seg) => ROLE_INBOX_SEGMENTS.has(seg))) {
    return true;
  }
  return false;
}

export function analyzeOutreachDeliverability(params: {
  recipientEmails: string[];
  sentFromEmail?: string;
  includeLogoFooter?: boolean;
}): DeliverabilityWarning[] {
  const uniqueRecipients = Array.from(
    new Set(
      (params.recipientEmails || [])
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@'))
    )
  );
  const warnings: DeliverabilityWarning[] = [];

  if (uniqueRecipients.length > 1) {
    warnings.push({
      id: 'multiple_recipients',
      severity: 'high',
      title: `Sending to ${uniqueRecipients.length} addresses in one email`,
      detail:
        'Pitching multiple recipients at once is a strong spam-filter signal on cold outreach. Keep cold emails 1-to-1 (one recipient per message).',
      emails: uniqueRecipients,
    });
  }

  const roleRecipients = uniqueRecipients.filter((em) => isRoleInboxEmail(em));
  if (roleRecipients.length > 0) {
    warnings.push({
      id: 'role_recipients',
      severity: 'high',
      title:
        roleRecipients.length === 1
          ? `Role inbox recipient (${roleRecipients[0]})`
          : `${roleRecipients.length} role inbox recipients (${roleRecipients.join(', ')})`,
      detail:
        'Generic role addresses (info@, contact@, press@, careers@, support@) often route to shared groups or ticketing queues where cold pitches get marked as spam. Prefer a named decision-maker when available.',
      emails: roleRecipients,
    });
  }

  const cleanFrom = (params.sentFromEmail || '').trim().toLowerCase();
  if (cleanFrom && isRoleInboxEmail(cleanFrom)) {
    warnings.push({
      id: 'role_sender',
      severity: 'medium',
      title: `Sending from a role mailbox (${cleanFrom})`,
      detail:
        'Role sender addresses like partners@ or hello@ have weaker cold deliverability than a named person mailbox (e.g. joshua@...).',
      emails: [cleanFrom],
    });
  }

  if (params.includeLogoFooter) {
    warnings.push({
      id: 'html_logo_footer',
      severity: 'medium',
      title: 'HTML logo & website link footer is enabled',
      detail:
        'External logo images and clickable links raise spam scores on first-touch cold emails. Keep plain-text mode on until the prospect replies.',
    });
  }

  return warnings;
}

function deriveWebsiteDisplay(websiteUrl?: string, explicitDisplay?: string): string {
  if (explicitDisplay?.trim()) return explicitDisplay.trim();
  const raw = (websiteUrl || '').trim();
  if (!raw) return ACES_WEBSITE_DISPLAY;
  return raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

function normalizeWebsiteUrl(websiteUrl?: string): string {
  const raw = (websiteUrl || '').trim();
  if (!raw) return ACES_WEBSITE_URL;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripExistingSignOff(text: string): string {
  const lines = text.split('\n');
  // Look from the bottom for a standard closing line within the last 8 lines
  const searchStart = Math.max(0, lines.length - 9);
  for (let i = searchStart; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (
      /^(best|best regards|warm regards|regards|thanks|thank you|cheers|sincerely|kind regards)[,!]?$/i.test(
        trimmed
      )
    ) {
      return lines.slice(0, i).join('\n').trim();
    }
  }
  return text.trim();
}

function splitWallOfTextIntoParagraphs(text: string): string {
  const clean = text.trim();
  if (!clean || clean.includes('\n\n') || clean.length < 220) {
    return clean;
  }

  // Split into sentences while avoiding common abbreviations (Dr., Mr., e.g., etc.)
  const sentences = clean
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“‘(\[])/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length < 3) return clean;

  // Group into 2–3 crisp paragraphs (keep closing question/CTA as its own final paragraph)
  const paragraphs: string[] = [];
  if (sentences.length === 3) {
    paragraphs.push(sentences[0]);
    paragraphs.push(sentences[1]);
    paragraphs.push(sentences[2]);
  } else if (sentences.length === 4) {
    paragraphs.push(`${sentences[0]} ${sentences[1]}`);
    paragraphs.push(sentences[2]);
    paragraphs.push(sentences[3]);
  } else {
    const secondLast = sentences[sentences.length - 2];
    const endsWithTwoPartCta = /\?$/.test(secondLast);
    const tailCount = endsWithTwoPartCta ? 2 : 1;
    const head = sentences.slice(0, sentences.length - tailCount);
    const tail = sentences.slice(sentences.length - tailCount);
    const mid = Math.ceil(head.length / 2);
    paragraphs.push(head.slice(0, mid).join(' '));
    if (mid < head.length) {
      paragraphs.push(head.slice(mid).join(' '));
    }
    paragraphs.push(tail.join(' '));
  }

  return paragraphs.filter(Boolean).join('\n\n');
}

export function buildPlainTextFooter(info: EmailFooterInfo): string {
  const name = info.senderName.trim() || 'ACES Intelligence Team';
  const org = info.senderCompany?.trim() || 'ACES Intelligence';
  const titleLine = info.senderTitle?.trim()
    ? `${info.senderTitle.trim()}, ${org}`
    : org;
  const includeWebsiteLink = info.includeWebsiteLink === true;
  const website = includeWebsiteLink
    ? info.websiteUrl !== undefined
      ? info.websiteUrl.trim()
        ? normalizeWebsiteUrl(info.websiteUrl)
        : ''
      : ACES_WEBSITE_URL
    : '';
  const lines = ['Best,', name, titleLine];
  if (website) lines.push(website);
  if (info.extraLine?.trim()) lines.push(info.extraLine.trim());
  return lines.join('\n');
}

const GENERIC_CONTACT_LABELS =
  /^(general|unspecified|team|contact|contact form|inquiry|inquiries|partnerships?|sales|info|hello|hi|support|admin|press|careers|recruiting|vendors?|operations|ops|office|company contact|external contact)$/i;

export function resolveRecipientGreeting(
  companyName: string,
  recipientName?: string
): { greetingTarget: string; isNamedPerson: boolean } {
  const cleanCompany = (companyName || '').trim();
  const teamLabel = cleanCompany
    ? /\bteam$/i.test(cleanCompany)
      ? cleanCompany
      : `${cleanCompany} team`
    : 'team';

  const rawPerson = (recipientName || '').trim();
  if (!rawPerson) {
    return { greetingTarget: teamLabel, isNamedPerson: false };
  }

  // Strip parenthetical roles like "Alex Rivera (CTO)" or "Jane Doe (from notes)"
  const cleanedPerson = rawPerson.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const lower = cleanedPerson.toLowerCase();
  const lowerCompany = cleanCompany.toLowerCase();

  if (
    !cleanedPerson ||
    cleanedPerson.includes('@') ||
    GENERIC_CONTACT_LABELS.test(cleanedPerson) ||
    /\b(team|inbox|contact|form|support|partnerships?|sales|hello|info|portal)\b/i.test(lower) ||
    (lowerCompany && lower === lowerCompany)
  ) {
    return { greetingTarget: teamLabel, isNamedPerson: false };
  }

  // Extract first name (e.g. "Vincent Tan" -> "Vincent", "Dr. Maria Santos" -> "Maria")
  const tokens = cleanedPerson
    .replace(/^(mr\.?|ms\.?|mrs\.?|dr\.?|prof\.?)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  const firstName = tokens[0]?.replace(/[^a-zA-ZÀ-ÿ'-]/g, '') || '';

  if (firstName.length >= 2 && !GENERIC_CONTACT_LABELS.test(firstName)) {
    return { greetingTarget: firstName, isNamedPerson: true };
  }

  return { greetingTarget: teamLabel, isNamedPerson: false };
}

export function formatEmailBody(
  rawBody: string,
  options: {
    companyName: string;
    recipientName?: string;
    channel: OutreachChannel;
    senderName: string;
    senderTitle?: string;
    senderCompany?: string;
    websiteUrl?: string;
    extraLine?: string;
    includeFooter?: boolean;
    includeWebsiteLink?: boolean;
  }
): string {
  const normalized = rawBody.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return '';

  const isEmailChannel = options.channel === 'email' || options.channel === 'meeting';
  const { greetingTarget } = resolveRecipientGreeting(options.companyName, options.recipientName);

  if (!isEmailChannel) {
    return normalized.replace(/\n{3,}/g, '\n\n');
  }

  // 1) Separate any inline greeting from the first sentence ("Hi Vincent, I saw..." -> "Hi Vincent,\n\nI saw...")
  let working = normalized;
  let greetingLine = `Hi ${greetingTarget},`;

  const inlineGreeting = working.match(
    /^(Hi|Hello|Hey|Dear)\s+([^\n,!:;—–-]{1,65})([,!:;])\s*([\s\S]*)$/i
  );
  if (inlineGreeting) {
    greetingLine = `${inlineGreeting[1]} ${greetingTarget},`;
    working = (inlineGreeting[4] || '').trim();
  }

  // 2) Handle inline trailing sign-off stuck at the end of a paragraph (e.g. "...directly? Best, Joshua | ACES Intelligence")
  working = working.replace(
    /\s+(Best|Best regards|Warm regards|Thanks|Regards),\s+[^\n]{2,120}$/i,
    ''
  );

  // 3) Strip multi-line sign-off if present so we can re-attach a clean uniform footer
  const coreContent = stripExistingSignOff(working).replace(/\n{3,}/g, '\n\n');

  // 4) Break any single-block wall of text into readable paragraphs
  const formattedCore = coreContent
    .split(/\n{2,}/)
    .map((block) => splitWallOfTextIntoParagraphs(block.replace(/\n+/g, ' ').trim()))
    .filter(Boolean)
    .join('\n\n');

  if (options.includeFooter === false) {
    return `${greetingLine}\n\n${formattedCore}`.trim();
  }

  const footer = buildPlainTextFooter({
    senderName: options.senderName,
    senderTitle: options.senderTitle,
    senderCompany: options.senderCompany,
    websiteUrl: options.websiteUrl,
    extraLine: options.extraLine,
    includeWebsiteLink: options.includeWebsiteLink === true,
  });

  return `${greetingLine}\n\n${formattedCore}\n\n${footer}`.trim();
}

export function buildRichEmailHtml(
  plainBody: string,
  options: {
    senderName: string;
    senderTitle?: string;
    senderCompany?: string;
    websiteUrl?: string;
    websiteDisplay?: string;
    extraLine?: string;
    logoUrl: string;
    includeLogoFooter?: boolean;
  }
): string {
  const normalized = plainBody.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const includeLogoFooter = options.includeLogoFooter === true;

  // If including the branded HTML footer, strip the plain-text trailing sign-off so it isn't duplicated
  const bodyWithoutFooter = includeLogoFooter ? stripExistingSignOff(normalized) : normalized;
  const paragraphs = bodyWithoutFooter
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const paragraphsHtml = paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;color:#101e40;">${escapeHtml(
          p
        ).replace(/\n/g, '<br />')}</p>`
    )
    .join('');

  if (!includeLogoFooter) {
    return `<div>${paragraphsHtml}</div>`;
  }

  const name = escapeHtml(options.senderName.trim() || 'ACES Intelligence Team');
  const org = options.senderCompany?.trim() || 'ACES Intelligence';
  const titleText = options.senderTitle?.trim()
    ? `${escapeHtml(options.senderTitle.trim())}, ${escapeHtml(org)}`
    : escapeHtml(org);
  const safeLogoUrl = escapeHtml(options.logoUrl);
  const resolvedWebsiteUrl =
    options.websiteUrl !== undefined
      ? options.websiteUrl.trim()
        ? normalizeWebsiteUrl(options.websiteUrl)
        : ''
      : ACES_WEBSITE_URL;
  const resolvedWebsiteDisplay = deriveWebsiteDisplay(resolvedWebsiteUrl, options.websiteDisplay);
  const extraLineHtml = options.extraLine?.trim()
    ? `<div style="font-size:12px;color:#5a6680;line-height:1.4;margin-top:2px;">${escapeHtml(
        options.extraLine.trim()
      )}</div>`
    : '';
  const websiteHtml = resolvedWebsiteUrl
    ? `<div style="font-size:12.5px;line-height:1.4;margin-top:3px;">
        <a href="${escapeHtml(resolvedWebsiteUrl)}" target="_blank" style="color:#1548ed;font-weight:600;text-decoration:none;">${escapeHtml(resolvedWebsiteDisplay)}</a>
      </div>`
    : '';

  const footerHtml = `
<p style="margin:16px 0 12px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#101e40;">Best,</p>
<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-top:1px solid #e3e9f5;padding-top:12px;margin-top:4px;">
  <tr>
    <td style="padding:12px 14px 4px 0;vertical-align:middle;">
      <a href="${escapeHtml(resolvedWebsiteUrl || ACES_WEBSITE_URL)}" target="_blank" style="text-decoration:none;">
        <img src="${safeLogoUrl}" alt="${escapeHtml(org)}" width="54" height="42" style="display:block;border:0;width:54px;height:42px;" />
      </a>
    </td>
    <td style="padding:12px 0 4px 12px;border-left:2px solid #1548ed;vertical-align:middle;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <div style="font-size:14px;font-weight:700;color:#0a1430;line-height:1.3;">${name}</div>
      <div style="font-size:12.5px;color:#5a6680;line-height:1.4;margin-top:2px;">${titleText}</div>
      ${websiteHtml}
      ${extraLineHtml}
    </td>
  </tr>
</table>`.trim();

  return `<div>${paragraphsHtml}${footerHtml}</div>`;
}

export async function copyRichEmailToClipboard(params: {
  plainBody: string;
  senderName: string;
  senderTitle?: string;
  senderCompany?: string;
  websiteUrl?: string;
  websiteDisplay?: string;
  extraLine?: string;
  logoUrl: string;
  includeLogoFooter?: boolean;
}): Promise<{ richCopied: boolean }> {
  const html = buildRichEmailHtml(params.plainBody, {
    senderName: params.senderName,
    senderTitle: params.senderTitle,
    senderCompany: params.senderCompany,
    websiteUrl: params.websiteUrl,
    websiteDisplay: params.websiteDisplay,
    extraLine: params.extraLine,
    logoUrl: params.logoUrl,
    includeLogoFooter: params.includeLogoFooter,
  });

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([params.plainBody], { type: 'text/plain' }),
        }),
      ]);
      return { richCopied: true };
    } catch {
      // Fallback to plain text copy below
    }
  }

  await navigator.clipboard.writeText(params.plainBody);
  return { richCopied: false };
}

export function getEmailLogoUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/aces-email-logo.png`;
  }
  return 'https://leads.acesintelligence.xyz/aces-email-logo.png';
}

export function extractFooterSenderFromBody(plainBody: string): {
  senderName: string;
  senderTitle: string;
} {
  const lines = plainBody.replace(/\r\n/g, '\n').split('\n');
  const searchStart = Math.max(0, lines.length - 8);
  for (let i = searchStart; i < lines.length; i++) {
    if (/^(best|best regards|warm regards|regards|thanks|thank you|cheers|sincerely|kind regards)[,!]?$/i.test(lines[i].trim())) {
      const nameLine = (lines[i + 1] || '').trim();
      const titleLine = (lines[i + 2] || '').trim();
      const parsedTitle = titleLine
        .replace(/,?\s*ACES Intelligence$/i, '')
        .replace(/^https?:\/\/.*$/i, '')
        .trim();
      return {
        senderName: nameLine && !/^https?:\/\//i.test(nameLine) ? nameLine : 'ACES Intelligence Team',
        senderTitle: parsedTitle,
      };
    }
  }
  return { senderName: 'ACES Intelligence Team', senderTitle: '' };
}

