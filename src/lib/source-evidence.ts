import type { Company } from './types';

export interface SourceEvidenceFields {
  source_url?: string;
  source_post_title?: string;
  source_post_excerpt?: string;
  source_posted_at?: string;
}

const EVIDENCE_MARKER_START = '[[ACES_SOURCE_EVIDENCE]]';
const EVIDENCE_MARKER_END = '[[/ACES_SOURCE_EVIDENCE]]';

/**
 * Formats a scraped post/page publication date into a crisp human-readable badge label.
 * Supports ISO timestamps ("2026-11-28T10:00:00Z"), ISO dates ("2026-11-28"),
 * or relative/partial strings ("3 days ago", "Nov 2026").
 */
export function formatPostedDate(raw?: string | null): string {
  const value = (raw || '').trim();
  if (!value) return '';

  // ISO date or ISO timestamp
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(value);
  if (isoMatch) {
    const dt = new Date(
      isoMatch[0].includes('T') ? value : `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}T00:00:00Z`
    );
    if (!Number.isNaN(dt.getTime())) {
      const formatted = dt.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
      const diffMs = Date.now() - dt.getTime();
      const diffDays = Math.floor(diffMs / 86_400_000);
      if (diffDays === 0) return `${formatted} (today)`;
      if (diffDays === 1) return `${formatted} (1d ago)`;
      if (diffDays > 1 && diffDays <= 45) return `${formatted} (${diffDays}d ago)`;
      return formatted;
    }
  }

  // Try general JS Date parse if it contains a 4-digit year
  if (/\b20\d{2}\b/.test(value)) {
    const dt = new Date(value);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }

  return value;
}

/**
 * Returns a clean, readable label for a source URL (domain + trimmed path),
 * distinguishing specific posts/pages from bare homepages.
 */
export function formatSourceUrlLabel(rawUrl?: string | null): {
  label: string;
  platformLabel: string;
  isSpecificPost: boolean;
} {
  const url = (rawUrl || '').trim();
  if (!url) return { label: '', platformLabel: 'Source', isSpecificPost: false };

  try {
    const parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = parsed.hostname.replace(/^www\./i, '');
    const path = parsed.pathname.replace(/\/+$/, '');
    const hasPath = path.length > 1;
    const lowerHost = host.toLowerCase();

    let platformLabel = 'Website';
    if (lowerHost.includes('facebook.com') || lowerHost.includes('fb.com')) {
      platformLabel = /\/(posts|permalink|reel|videos|photo|groups)\b/i.test(path)
        ? 'Facebook Post'
        : 'Facebook Page';
    } else if (lowerHost.includes('instagram.com') || lowerHost.includes('instagr.am')) {
      platformLabel = /\/(p|reel|tv)\b/i.test(path) ? 'Instagram Post' : 'Instagram Profile';
    } else if (lowerHost === 'x.com' || lowerHost === 'twitter.com' || lowerHost.endsWith('.x.com') || lowerHost.endsWith('.twitter.com')) {
      platformLabel = /\/status\/\d+/i.test(path) ? 'X Post' : 'X Profile';
    } else if (lowerHost.includes('linkedin.com')) {
      platformLabel = /\/(jobs|posts|feed\/update)\b/i.test(path)
        ? 'LinkedIn Post / Job'
        : 'LinkedIn';
    } else if (/\/(jobs|careers|hiring|openings|apply|job)\b/i.test(path)) {
      platformLabel = 'Job / Hiring Post';
    } else if (/\/(blog|news|press|updates|announcements|rfp|vendors)\b/i.test(path)) {
      platformLabel = 'Article / Post';
    } else if (hasPath) {
      platformLabel = 'Web Page';
    }

    const fullDisplay = hasPath ? `${host}${path}` : host;
    const label = fullDisplay.length > 54 ? `${fullDisplay.slice(0, 51)}…` : fullDisplay;
    return {
      label,
      platformLabel,
      isSpecificPost: hasPath || Boolean(parsed.search),
    };
  } catch {
    return {
      label: url.slice(0, 54),
      platformLabel: 'Source',
      isSpecificPost: false,
    };
  }
}

/**
 * Strips any internal serialized source-evidence block from freeform notes
 * so users always see clean human notes.
 */
export function stripSourceEvidenceFromNotes(notes?: string | null): string {
  const raw = notes || '';
  const startIdx = raw.indexOf(EVIDENCE_MARKER_START);
  if (startIdx < 0) return raw;
  const endIdx = raw.indexOf(EVIDENCE_MARKER_END, startIdx);
  if (endIdx < 0) return raw.slice(0, startIdx).trimEnd();
  const before = raw.slice(0, startIdx).trimEnd();
  const after = raw.slice(endIdx + EVIDENCE_MARKER_END.length).trimStart();
  return [before, after].filter(Boolean).join('\n\n');
}

/**
 * Parses source evidence embedded inside notes (used as an automatic fallback when
 * optional Supabase migrations 004/008 have not been applied yet).
 */
export function parseSourceEvidenceFromNotes(notes?: string | null): {
  source_post_title: string;
  source_post_excerpt: string;
  source_posted_at: string;
  x_url: string;
} {
  const raw = notes || '';
  const startIdx = raw.indexOf(EVIDENCE_MARKER_START);
  if (startIdx < 0) {
    return { source_post_title: '', source_post_excerpt: '', source_posted_at: '', x_url: '' };
  }
  const endIdx = raw.indexOf(EVIDENCE_MARKER_END, startIdx);
  const jsonSlice = (
    endIdx >= 0
      ? raw.slice(startIdx + EVIDENCE_MARKER_START.length, endIdx)
      : raw.slice(startIdx + EVIDENCE_MARKER_START.length)
  ).trim();
  try {
    const parsed = JSON.parse(jsonSlice) as {
      t?: string;
      e?: string;
      d?: string;
      x?: string;
    };
    return {
      source_post_title: (parsed.t || '').trim(),
      source_post_excerpt: (parsed.e || '').trim(),
      source_posted_at: (parsed.d || '').trim(),
      x_url: (parsed.x || '').trim(),
    };
  } catch {
    return { source_post_title: '', source_post_excerpt: '', source_posted_at: '', x_url: '' };
  }
}

/**
 * Embeds source evidence into notes as a compact fallback block so production
 * Supabase instances without optional migrations never lose post provenance or X URL data.
 */
export function embedSourceEvidenceInNotes(
  notes: string | null | undefined,
  evidence: {
    source_post_title?: string;
    source_post_excerpt?: string;
    source_posted_at?: string;
    x_url?: string;
  }
): string {
  const cleanNotes = stripSourceEvidenceFromNotes(notes);
  const t = (evidence.source_post_title || '').trim().slice(0, 220);
  const e = (evidence.source_post_excerpt || '').trim().slice(0, 700);
  const d = (evidence.source_posted_at || '').trim().slice(0, 80);
  const x = (evidence.x_url || '').trim().slice(0, 260);

  if (!t && !e && !d && !x) return cleanNotes;

  const payload = JSON.stringify({
    ...(t ? { t } : {}),
    ...(e ? { e } : {}),
    ...(d ? { d } : {}),
    ...(x ? { x } : {}),
  });
  const block = `${EVIDENCE_MARKER_START}${payload}${EVIDENCE_MARKER_END}`;
  return cleanNotes ? `${cleanNotes}\n\n${block}` : block;
}

/**
 * Hydrates Company records returned from Supabase or local JSON so source_post_title,
 * source_post_excerpt, source_posted_at, and x_url are always populated and notes stay clean.
 */
export function hydrateCompanySourceEvidence<T extends Company>(company: T): T {
  const embedded = parseSourceEvidenceFromNotes(company.notes);
  const cleanNotes = stripSourceEvidenceFromNotes(company.notes);
  return {
    ...company,
    source_post_title: (company.source_post_title || '').trim() || embedded.source_post_title,
    source_post_excerpt: (company.source_post_excerpt || '').trim() || embedded.source_post_excerpt,
    source_posted_at: (company.source_posted_at || '').trim() || embedded.source_posted_at,
    x_url: (company.x_url || '').trim() || embedded.x_url,
    notes: cleanNotes,
  };
}
