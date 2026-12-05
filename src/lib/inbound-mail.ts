import { normalizeDomain, normalizeEmail } from './constants';
import { db } from './db';
import {
  buildEmailSnippet,
  parseEmailAddress,
  parseEmailAddressList,
  parseRawMimeEmail,
  stripHtmlToText,
} from './mime-parser';
import type { InboundEmail, InboundEmailAttachment } from './types';

const GENERIC_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'zoho.com',
  'gmx.com',
  'fastmail.com',
  'yandex.com',
]);

export interface InboundEmailInput {
  from?: string;
  from_email?: string;
  from_name?: string;
  to?: string;
  to_email?: string;
  cc?: string | string[];
  reply_to?: string;
  subject?: string;
  text?: string;
  text_body?: string;
  html?: string;
  html_body?: string;
  raw_mime?: string;
  message_id?: string;
  in_reply_to?: string;
  references?: string;
  references_header?: string;
  attachments?: InboundEmailAttachment[];
  received_at?: string;
  source?: 'cloudflare_worker' | 'test_simulator' | 'manual';
}

export interface IngestInboundResult {
  email: InboundEmail;
  deduplicated: boolean;
  matchedCompanyName: string | null;
  matchedContactName: string | null;
  updatedOutreachId: string | null;
}

export async function ingestInboundEmail(input: InboundEmailInput): Promise<IngestInboundResult> {
  let fromEmail = '';
  let fromName = '';
  let toEmail = '';
  let cc: string[] = [];
  let replyTo = '';
  let subject = '';
  let textBody = '';
  let htmlBody = '';
  let messageId = '';
  let inReplyTo = '';
  let referencesHeader = '';
  let receivedAt = input.received_at || new Date().toISOString();
  let attachments: InboundEmailAttachment[] = Array.isArray(input.attachments)
    ? input.attachments
    : [];

  if (input.raw_mime && input.raw_mime.trim()) {
    const parsed = parseRawMimeEmail(input.raw_mime, {
      from: input.from_email || input.from,
      to: input.to_email || input.to,
      subject: input.subject,
      message_id: input.message_id,
      in_reply_to: input.in_reply_to,
    });
    fromEmail = parsed.from_email;
    fromName = parsed.from_name || (input.from_name || '').trim();
    toEmail = parsed.to_email;
    cc = parsed.cc;
    replyTo = parsed.reply_to;
    subject = parsed.subject;
    textBody = parsed.text_body;
    htmlBody = parsed.html_body;
    messageId = parsed.message_id;
    inReplyTo = parsed.in_reply_to;
    referencesHeader = parsed.references_header;
    receivedAt = input.received_at || parsed.received_at;
    attachments = parsed.attachments.length > 0 ? parsed.attachments : attachments;
  } else {
    const fromParsed = parseEmailAddress(input.from_email || input.from || '');
    const toParsed = parseEmailAddress(input.to_email || input.to || '');
    const replyParsed = parseEmailAddress(input.reply_to || '');
    fromEmail = fromParsed.email || normalizeEmail(input.from_email || input.from || '');
    fromName = (input.from_name || '').trim() || fromParsed.name;
    toEmail = toParsed.email || normalizeEmail(input.to_email || input.to || '');
    cc = parseEmailAddressList(input.cc);
    replyTo = replyParsed.email;
    subject = (input.subject || '').trim() || '(No Subject)';
    htmlBody = (input.html_body ?? input.html ?? '').trim();
    textBody = (input.text_body ?? input.text ?? '').trim() || (htmlBody ? stripHtmlToText(htmlBody) : '');
    messageId = (input.message_id || '').trim();
    inReplyTo = (input.in_reply_to || '').trim();
    referencesHeader = (input.references_header || input.references || '').trim();
  }

  fromEmail = normalizeEmail(fromEmail);
  toEmail = normalizeEmail(toEmail);

  if (!fromEmail) {
    throw new Error('Inbound email is missing a sender ("from") address.');
  }
  if (!toEmail) {
    toEmail = 'inbox@acesintelligence.xyz';
  }

  // Deduplicate Cloudflare retries by Message-ID
  if (messageId) {
    const existing = await db.findInboundEmailByMessageId(messageId);
    if (existing) {
      return {
        email: existing,
        deduplicated: true,
        matchedCompanyName: null,
        matchedContactName: null,
        updatedOutreachId: null,
      };
    }
  }

  const snippet = buildEmailSnippet(textBody, htmlBody);

  // Auto-match against CRM Contacts, Companies, Outreach Logs, and Team Members
  const [contacts, companies, outreachLogs, team] = await Promise.all([
    db.listContacts(),
    db.listCompanies(),
    db.listOutreachLogs(),
    db.listTeamMembers(),
  ]);

  const matchedContact =
    contacts.find((c) => normalizeEmail(c.email) === fromEmail) ||
    (replyTo ? contacts.find((c) => normalizeEmail(c.email) === normalizeEmail(replyTo)) : undefined) ||
    null;

  let matchedCompany = matchedContact
    ? companies.find((c) => c.id === matchedContact.company_id) || null
    : null;

  if (!matchedCompany) {
    const senderDomain = fromEmail.split('@')[1]?.toLowerCase() || '';
    if (senderDomain && !GENERIC_WEBMAIL_DOMAINS.has(senderDomain)) {
      const normalizedSenderDomain = normalizeDomain(senderDomain);
      matchedCompany =
        companies.find(
          (c) =>
            normalizeDomain(c.domain || c.website) === normalizedSenderDomain
        ) || null;
    }
  }

  // Match to most recent outreach log (exact recipient_email/recipient_emails match first, then same company email outreach)
  const matchedOutreach =
    outreachLogs.find(
      (l) =>
        (l.recipient_email && normalizeEmail(l.recipient_email) === fromEmail) ||
        (Array.isArray(l.recipient_emails) &&
          l.recipient_emails.some((em) => normalizeEmail(em) === fromEmail))
    ) ||
    (matchedCompany
      ? outreachLogs.find(
          (l) => l.company_id === matchedCompany.id && l.channel === 'email'
        )
      : undefined) ||
    null;

  // Auto-assign to matching team member if addressed to their @acesintelligence.xyz email
  const assignedMember =
    team.find((m) => m.active && normalizeEmail(m.email) === toEmail) || null;

  const created = await db.createInboundEmail({
    from_email: fromEmail,
    from_name: fromName || matchedContact?.full_name || '',
    to_email: toEmail,
    cc,
    reply_to: replyTo,
    subject,
    text_body: textBody,
    html_body: htmlBody,
    snippet,
    message_id: messageId,
    in_reply_to: inReplyTo,
    references_header: referencesHeader,
    attachments,
    status: 'unread',
    starred: false,
    company_id: matchedCompany?.id || matchedOutreach?.company_id || null,
    contact_id: matchedContact?.id || matchedOutreach?.contact_id || null,
    outreach_log_id: matchedOutreach?.id || null,
    assigned_to: assignedMember?.id || matchedCompany?.owner_id || null,
    source: input.source || 'cloudflare_worker',
    received_at: receivedAt,
  });

  // Automatically mark matched outreach log as Replied so Outreach History stays in sync
  let updatedOutreachId: string | null = null;
  if (matchedOutreach) {
    try {
      const dateStr = receivedAt.slice(0, 10);
      const replyNote = `Inbound reply received (${dateStr}) from ${fromEmail}: "${snippet.slice(0, 120)}"`;
      const nextOutcome = matchedOutreach.outcome
        ? `${matchedOutreach.outcome}\n${replyNote}`
        : replyNote;
      const nextStatus =
        matchedOutreach.reply_status === 'awaiting' ||
        matchedOutreach.reply_status === 'no_response'
          ? 'neutral'
          : matchedOutreach.reply_status;

      await db.updateOutreachLog(matchedOutreach.id, {
        replied: true,
        reply_status: nextStatus,
        outcome: nextOutcome,
      });
      updatedOutreachId = matchedOutreach.id;
    } catch {
      // Non-fatal: inbound email is already safely saved
    }
  }

  return {
    email: created,
    deduplicated: false,
    matchedCompanyName: matchedCompany?.name || null,
    matchedContactName: matchedContact?.full_name || null,
    updatedOutreachId,
  };
}
