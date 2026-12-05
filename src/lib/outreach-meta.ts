import type { OutreachContactMethod, OutreachContactMethodType, OutreachLog } from './types';

const META_START = '[[ACES_OUTREACH_META]]';
const META_END = '[[/ACES_OUTREACH_META]]';

const VALID_METHOD_TYPES: OutreachContactMethodType[] = [
  'email',
  'contact_form',
  'linkedin',
  'whatsapp',
  'phone',
  'vendor_portal',
  'other',
];

export interface OutreachMetaFields {
  sent_from_email?: string;
  recipient_email?: string;
  recipient_emails?: string[];
  contact_methods?: OutreachContactMethod[];
  is_external?: boolean;
  external_source?: string;
  is_archived?: boolean;
  archive_reason?: string;
}

export function normalizeRecipientEmails(
  single?: string | null,
  list?: string[] | null,
  methods?: OutreachContactMethod[] | null
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const pushRaw = (raw?: string | null) => {
    if (!raw) return;
    // Allow comma, semicolon, or whitespace separated inputs
    const parts = raw.split(/[\s,;]+/).map((p) => p.trim().toLowerCase());
    for (const part of parts) {
      if (!part || !part.includes('@')) continue;
      if (!seen.has(part)) {
        seen.add(part);
        out.push(part.slice(0, 160));
      }
    }
  };

  pushRaw(single);
  if (Array.isArray(list)) {
    for (const item of list) pushRaw(item);
  }
  if (Array.isArray(methods)) {
    for (const m of methods) {
      if (m.type === 'email') pushRaw(m.value);
    }
  }
  return out;
}

export function normalizeContactMethods(
  methods?: OutreachContactMethod[] | null
): OutreachContactMethod[] {
  if (!Array.isArray(methods)) return [];
  const out: OutreachContactMethod[] = [];
  const seen = new Set<string>();

  for (const item of methods) {
    if (!item || typeof item !== 'object') continue;
    const type: OutreachContactMethodType = VALID_METHOD_TYPES.includes(item.type)
      ? item.type
      : 'other';
    const rawVal = String(item.value || '').trim();
    if (!rawVal) continue;
    const value = type === 'email' ? rawVal.toLowerCase().slice(0, 160) : rawVal.slice(0, 300);
    const label = item.label ? String(item.label).trim().slice(0, 80) : undefined;
    const dedupKey = `${type}:${value.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push(label ? { type, value, label } : { type, value });
  }
  return out.slice(0, 25);
}

export function stripOutreachMetaFromBody(body?: string | null): string {
  const raw = body || '';
  const startIdx = raw.indexOf(META_START);
  if (startIdx < 0) return raw;
  const endIdx = raw.indexOf(META_END, startIdx);
  if (endIdx < 0) return raw.slice(0, startIdx).trimEnd();
  const before = raw.slice(0, startIdx).trimEnd();
  const after = raw.slice(endIdx + META_END.length).trimStart();
  return [before, after].filter(Boolean).join('\n\n');
}

export function parseOutreachMetaFromBody(body?: string | null): OutreachMetaFields {
  const raw = body || '';
  const startIdx = raw.indexOf(META_START);
  if (startIdx < 0) return {};
  const endIdx = raw.indexOf(META_END, startIdx);
  const jsonSlice = (
    endIdx >= 0
      ? raw.slice(startIdx + META_START.length, endIdx)
      : raw.slice(startIdx + META_START.length)
  ).trim();
  try {
    const parsed = JSON.parse(jsonSlice) as {
      f?: string;
      r?: string;
      rs?: string[];
      m?: Array<{ t?: string; v?: string; l?: string }>;
      x?: boolean;
      s?: string;
      a?: boolean;
      ar?: string;
    };
    const contact_methods = normalizeContactMethods(
      Array.isArray(parsed.m)
        ? parsed.m.map((item) => ({
            type: (item.t || 'other') as OutreachContactMethodType,
            value: item.v || '',
            label: item.l,
          }))
        : []
    );
    const recipient_emails = normalizeRecipientEmails(parsed.r, parsed.rs, contact_methods);
    return {
      sent_from_email: parsed.f ? String(parsed.f).trim().toLowerCase() : '',
      recipient_email: recipient_emails[0] || (parsed.r ? String(parsed.r).trim().toLowerCase() : ''),
      recipient_emails,
      contact_methods,
      is_external: Boolean(parsed.x),
      external_source: parsed.s ? String(parsed.s).trim() : '',
      is_archived: Boolean(parsed.a),
      archive_reason: parsed.ar ? String(parsed.ar).trim() : '',
    };
  } catch {
    return {};
  }
}

export function embedOutreachMetaInBody(
  body: string | null | undefined,
  meta: OutreachMetaFields
): string {
  const cleanBody = stripOutreachMetaFromBody(body);
  const f = (meta.sent_from_email || '').trim().toLowerCase().slice(0, 160);
  const contactMethods = normalizeContactMethods(meta.contact_methods);
  const recipientEmails = normalizeRecipientEmails(
    meta.recipient_email,
    meta.recipient_emails,
    contactMethods
  );
  const r = recipientEmails[0] || '';
  const x = Boolean(meta.is_external);
  const s = (meta.external_source || '').trim().slice(0, 100);
  const a = Boolean(meta.is_archived);
  const ar = (meta.archive_reason || '').trim().slice(0, 160);

  if (
    !f &&
    !r &&
    recipientEmails.length === 0 &&
    contactMethods.length === 0 &&
    !x &&
    !s &&
    !a &&
    !ar
  ) {
    return cleanBody;
  }

  const compactMethods = contactMethods.map((cm) => ({
    t: cm.type,
    v: cm.value,
    ...(cm.label ? { l: cm.label } : {}),
  }));

  const payload = JSON.stringify({
    ...(f ? { f } : {}),
    ...(r ? { r } : {}),
    ...(recipientEmails.length > 1 ? { rs: recipientEmails } : {}),
    ...(compactMethods.length > 0 ? { m: compactMethods } : {}),
    ...(x ? { x: true } : {}),
    ...(s ? { s } : {}),
    ...(a ? { a: true } : {}),
    ...(ar ? { ar } : {}),
  });
  const block = `${META_START}${payload}${META_END}`;
  return cleanBody ? `${cleanBody}\n\n${block}` : block;
}

export function hydrateOutreachLog<T extends OutreachLog>(log: T): T {
  const embedded = parseOutreachMetaFromBody(log.body);
  const cleanBody = stripOutreachMetaFromBody(log.body);
  const contact_methods = normalizeContactMethods(
    log.contact_methods && log.contact_methods.length > 0
      ? log.contact_methods
      : embedded.contact_methods
  );
  const recipient_emails = normalizeRecipientEmails(
    (log.recipient_email || '').trim() || embedded.recipient_email,
    log.recipient_emails && log.recipient_emails.length > 0
      ? log.recipient_emails
      : embedded.recipient_emails,
    contact_methods
  );
  return {
    ...log,
    body: cleanBody,
    sent_from_email: (log.sent_from_email || '').trim() || embedded.sent_from_email || '',
    recipient_email:
      recipient_emails[0] || (log.recipient_email || '').trim() || embedded.recipient_email || '',
    recipient_emails,
    contact_methods,
    is_external: Boolean(log.is_external || embedded.is_external),
    external_source: (log.external_source || '').trim() || embedded.external_source || '',
    is_archived: Boolean(log.is_archived || embedded.is_archived),
    archive_reason: (log.archive_reason || '').trim() || embedded.archive_reason || '',
  };
}
