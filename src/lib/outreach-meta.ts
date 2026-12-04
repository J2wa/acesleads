import type { OutreachLog } from './types';

const META_START = '[[ACES_OUTREACH_META]]';
const META_END = '[[/ACES_OUTREACH_META]]';

export interface OutreachMetaFields {
  sent_from_email?: string;
  recipient_email?: string;
  is_external?: boolean;
  external_source?: string;
  is_archived?: boolean;
  archive_reason?: string;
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
      x?: boolean;
      s?: string;
      a?: boolean;
      ar?: string;
    };
    return {
      sent_from_email: parsed.f ? String(parsed.f).trim().toLowerCase() : '',
      recipient_email: parsed.r ? String(parsed.r).trim().toLowerCase() : '',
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
  const r = (meta.recipient_email || '').trim().toLowerCase().slice(0, 160);
  const x = Boolean(meta.is_external);
  const s = (meta.external_source || '').trim().slice(0, 100);
  const a = Boolean(meta.is_archived);
  const ar = (meta.archive_reason || '').trim().slice(0, 160);

  if (!f && !r && !x && !s && !a && !ar) return cleanBody;

  const payload = JSON.stringify({
    ...(f ? { f } : {}),
    ...(r ? { r } : {}),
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
  return {
    ...log,
    body: cleanBody,
    sent_from_email: (log.sent_from_email || '').trim() || embedded.sent_from_email || '',
    recipient_email: (log.recipient_email || '').trim() || embedded.recipient_email || '',
    is_external: Boolean(log.is_external || embedded.is_external),
    external_source: (log.external_source || '').trim() || embedded.external_source || '',
    is_archived: Boolean(log.is_archived || embedded.is_archived),
    archive_reason: (log.archive_reason || '').trim() || embedded.archive_reason || '',
  };
}
