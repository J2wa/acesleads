import type { InboundEmailAttachment } from './types';

export interface ParsedMimeEmail {
  from_email: string;
  from_name: string;
  to_email: string;
  cc: string[];
  reply_to: string;
  subject: string;
  text_body: string;
  html_body: string;
  snippet: string;
  message_id: string;
  in_reply_to: string;
  references_header: string;
  received_at: string;
  attachments: InboundEmailAttachment[];
}

export function decodeRfc2047(input: string): string {
  if (!input || !input.includes('=?')) return input.trim();
  // Remove whitespace between adjacent encoded words per RFC 2047
  const collapsed = input.replace(/\?=\s+=\?/g, '?==?');
  return collapsed
    .replace(/=\?([^?]+)\?([bqBQ])\?([^?]*)\?=/g, (_full, charsetRaw: string, enc: string, text: string) => {
      try {
        const charset = charsetRaw.trim().toLowerCase();
        const encoding = enc.toUpperCase();
        let bytes: Buffer;
        if (encoding === 'B') {
          bytes = Buffer.from(text, 'base64');
        } else {
          const qp = text.replace(/_/g, ' ');
          bytes = decodeQuotedPrintableBytes(qp);
        }
        return decodeBufferWithCharset(bytes, charset);
      } catch {
        return text;
      }
    })
    .trim();
}

function decodeBufferWithCharset(buf: Buffer, charsetRaw: string): string {
  const charset = (charsetRaw || 'utf-8').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  try {
    if (charset === 'iso-8859-1' || charset === 'latin1' || charset === 'latin-1' || charset === 'windows-1252') {
      return new TextDecoder('windows-1252').decode(buf);
    }
    if (charset === 'utf-8' || charset === 'utf8' || charset === 'us-ascii' || charset === 'ascii') {
      return buf.toString('utf8');
    }
    return new TextDecoder(charset).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

function decodeQuotedPrintableBytes(input: string): Buffer {
  // Remove soft line breaks (= followed by CRLF or LF)
  const unwrapped = input.replace(/=\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < unwrapped.length; i++) {
    const ch = unwrapped[i];
    if (ch === '=' && i + 2 < unwrapped.length) {
      const hex = unwrapped.slice(i + 1, i + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        out.push(parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    out.push(unwrapped.charCodeAt(i) & 0xff);
  }
  return Buffer.from(out);
}

function decodePartBody(rawBody: string, transferEncoding: string, charset: string): string {
  const enc = (transferEncoding || '').trim().toLowerCase();
  if (enc === 'base64') {
    try {
      const clean = rawBody.replace(/\s+/g, '');
      const buf = Buffer.from(clean, 'base64');
      return decodeBufferWithCharset(buf, charset);
    } catch {
      return rawBody;
    }
  }
  if (enc === 'quoted-printable') {
    const buf = decodeQuotedPrintableBytes(rawBody);
    return decodeBufferWithCharset(buf, charset);
  }
  return rawBody;
}

export function parseEmailAddress(raw?: string): { name: string; email: string } {
  const decoded = decodeRfc2047((raw || '').trim());
  if (!decoded) return { name: '', email: '' };

  const angleMatch = decoded.match(/^(.*?)<([^<>\s]+@[^<>\s]+)>/);
  if (angleMatch) {
    const name = angleMatch[1].trim().replace(/^["']+|["']+$/g, '').trim();
    const email = angleMatch[2].trim().toLowerCase();
    return { name, email };
  }

  const bareMatch = decoded.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
  if (bareMatch) {
    return { name: '', email: bareMatch[1].trim().toLowerCase() };
  }

  return { name: decoded, email: '' };
}

export function parseEmailAddressList(raw?: string | string[]): string[] {
  if (!raw) return [];
  const joined = Array.isArray(raw) ? raw.join(', ') : raw;
  const matches = joined.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  return Array.from(new Set(matches.map((m) => m.trim().toLowerCase())));
}

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function buildEmailSnippet(textBody: string, htmlBody?: string, maxLen = 190): string {
  const source = (textBody || '').trim() || stripHtmlToText(htmlBody || '');
  // Strip quoted lines (> ...) for a cleaner inbox preview when possible
  const unquoted = source
    .split('\n')
    .filter((line) => !line.trim().startsWith('>'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  const pick = unquoted || source.replace(/\s+/g, ' ').trim();
  if (pick.length <= maxLen) return pick;
  return `${pick.slice(0, maxLen - 1).trimEnd()}…`;
}

function parseHeadersBlock(headerSection: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const unfolded = headerSection.replace(/\r?\n([ \t]+)/g, ' ');
  for (const line of unfolded.split(/\r?\n/)) {
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim().toLowerCase();
    const val = line.slice(colonIdx + 1).trim();
    if (!key) continue;
    headers[key] = headers[key] ? `${headers[key]}, ${val}` : val;
  }
  return headers;
}

function extractHeaderParam(headerVal: string, paramName: string): string {
  if (!headerVal) return '';
  const re = new RegExp(`${paramName}\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^;\\s]+))`, 'i');
  const match = headerVal.match(re);
  return (match?.[1] || match?.[2] || match?.[3] || '').trim();
}

function splitHeaderAndBody(raw: string): { headerText: string; bodyText: string } {
  const crlfSplit = raw.indexOf('\r\n\r\n');
  const lfSplit = raw.indexOf('\n\n');
  let idx = -1;
  let sepLen = 0;

  if (crlfSplit >= 0 && (lfSplit < 0 || crlfSplit < lfSplit)) {
    idx = crlfSplit;
    sepLen = 4;
  } else if (lfSplit >= 0) {
    idx = lfSplit;
    sepLen = 2;
  }

  if (idx < 0) return { headerText: raw, bodyText: '' };
  return {
    headerText: raw.slice(0, idx),
    bodyText: raw.slice(idx + sepLen),
  };
}

interface ExtractedParts {
  textParts: string[];
  htmlParts: string[];
  attachments: InboundEmailAttachment[];
}

function walkMimeEntity(rawEntity: string, out: ExtractedParts, depth = 0): void {
  if (depth > 8) return;
  const { headerText, bodyText } = splitHeaderAndBody(rawEntity);
  const headers = parseHeadersBlock(headerText);
  const contentType = headers['content-type'] || 'text/plain; charset=utf-8';
  const mimeType = contentType.split(';')[0].trim().toLowerCase();
  const transferEncoding = headers['content-transfer-encoding'] || '';
  const disposition = headers['content-disposition'] || '';
  const charset = extractHeaderParam(contentType, 'charset') || 'utf-8';

  if (mimeType.startsWith('multipart/')) {
    const boundary = extractHeaderParam(contentType, 'boundary');
    if (!boundary) {
      if (bodyText.trim()) out.textParts.push(bodyText.trim());
      return;
    }
    const marker = `--${boundary}`;
    const chunks = bodyText.split(marker);
    // First chunk is preamble, last chunk starts with "--"
    for (let i = 1; i < chunks.length; i++) {
      let part = chunks[i];
      if (part.startsWith('--')) break;
      part = part.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
      if (!part.trim()) continue;
      walkMimeEntity(part, out, depth + 1);
    }
    return;
  }

  const filename =
    decodeRfc2047(extractHeaderParam(disposition, 'filename')) ||
    decodeRfc2047(extractHeaderParam(contentType, 'name'));
  const isAttachment =
    /^attachment/i.test(disposition.trim()) ||
    (Boolean(filename) && mimeType !== 'text/plain' && mimeType !== 'text/html');

  if (isAttachment) {
    const approxSize =
      transferEncoding.trim().toLowerCase() === 'base64'
        ? Math.floor((bodyText.replace(/\s+/g, '').length * 3) / 4)
        : Buffer.byteLength(bodyText, 'utf8');
    out.attachments.push({
      filename: filename || 'attachment',
      content_type: mimeType || 'application/octet-stream',
      size: Math.max(0, approxSize),
    });
    return;
  }

  if (mimeType === 'text/plain') {
    const decoded = decodePartBody(bodyText, transferEncoding, charset).trim();
    if (decoded) out.textParts.push(decoded);
    return;
  }

  if (mimeType === 'text/html') {
    const decoded = decodePartBody(bodyText, transferEncoding, charset).trim();
    if (decoded) out.htmlParts.push(decoded);
    return;
  }
}

export function parseRawMimeEmail(
  rawMime: string,
  fallback?: {
    from?: string;
    to?: string;
    subject?: string;
    message_id?: string;
    in_reply_to?: string;
  }
): ParsedMimeEmail {
  const { headerText } = splitHeaderAndBody(rawMime);
  const headers = parseHeadersBlock(headerText);

  const fromParsed = parseEmailAddress(headers['from'] || fallback?.from || '');
  const toParsed = parseEmailAddress(fallback?.to || headers['to'] || '');
  const cc = parseEmailAddressList(headers['cc']);
  const replyToParsed = parseEmailAddress(headers['reply-to'] || '');

  const subject =
    decodeRfc2047(headers['subject'] || fallback?.subject || '').trim() || '(No Subject)';
  const messageId = (headers['message-id'] || fallback?.message_id || '').trim();
  const inReplyTo = (headers['in-reply-to'] || fallback?.in_reply_to || '').trim();
  const referencesHeader = (headers['references'] || '').trim();

  let receivedAt = new Date().toISOString();
  if (headers['date']) {
    const parsedDate = new Date(headers['date']);
    if (!Number.isNaN(parsedDate.getTime())) {
      receivedAt = parsedDate.toISOString();
    }
  }

  const extracted: ExtractedParts = {
    textParts: [],
    htmlParts: [],
    attachments: [],
  };
  walkMimeEntity(rawMime, extracted, 0);

  const htmlBody = extracted.htmlParts.join('\n').trim();
  const textBody =
    extracted.textParts.join('\n\n').trim() || (htmlBody ? stripHtmlToText(htmlBody) : '');

  return {
    from_email: fromParsed.email || (fallback?.from || '').trim().toLowerCase(),
    from_name: fromParsed.name,
    to_email: toParsed.email || (fallback?.to || '').trim().toLowerCase(),
    cc,
    reply_to: replyToParsed.email,
    subject,
    text_body: textBody,
    html_body: htmlBody,
    snippet: buildEmailSnippet(textBody, htmlBody),
    message_id: messageId,
    in_reply_to: inReplyTo,
    references_header: referencesHeader,
    received_at: receivedAt,
    attachments: extracted.attachments,
  };
}
