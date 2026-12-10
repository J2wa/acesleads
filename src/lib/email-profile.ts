import { normalizeEmail } from './constants';

export const GENERIC_WEBMAIL_DOMAINS = new Set<string>([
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
  'ymail.com',
  'fastmail.com',
]);

export type EmailProfileSource =
  | 'email_header'
  | 'workspace_mail'
  | 'workspace_contact'
  | 'workspace_team'
  | 'gravatar'
  | 'email_handle_ai'
  | 'email_handle';

export const EMAIL_PROFILE_SOURCE_LABELS: Record<EmailProfileSource, string> = {
  email_header: 'Email Display Name',
  workspace_mail: 'Workspace Inbound Email',
  workspace_contact: 'Workspace CRM Contact',
  workspace_team: 'ACES Team Member',
  gravatar: 'Public Gravatar Profile',
  email_handle_ai: 'AI-Segmented Email Handle',
  email_handle: 'Email Username',
};

export interface ParsedEmailProfileInput {
  email: string;
  explicitDisplayName: string;
  derivedName: string;
  domain: string;
  isCorporateDomain: boolean;
  inferredOrg: string;
  localPart: string;
}

const LOWERCASE_NAME_PARTICLES = new Set(['de', 'del', 'dela', 'la', 'van', 'von']);

function formatNameToken(token: string, index: number): string {
  const clean = token.trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (index > 0 && LOWERCASE_NAME_PARTICLES.has(low)) {
    return low;
  }
  if (low.startsWith('mc') && clean.length > 3) {
    return `Mc${clean.charAt(2).toUpperCase()}${clean.slice(3).toLowerCase()}`;
  }
  return `${clean.charAt(0).toUpperCase()}${clean.slice(1).toLowerCase()}`;
}

export function deriveProfileNameFromEmail(email: string): string {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !cleanEmail.includes('@')) return '';
  const rawLocal = cleanEmail.split('@')[0] || '';
  if (!rawLocal) return '';

  const withoutPlus = rawLocal.replace(/\+.*$/, '');
  const camelSplit = withoutPlus
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');

  const rawTokens = camelSplit.split(/[._\-\s]+/).filter(Boolean);
  const cleanedTokens = rawTokens
    .map((tok) => tok.replace(/^\d+|\d+$/g, ''))
    .filter((tok) => tok.length > 0);

  if (cleanedTokens.length === 0) {
    return formatNameToken(withoutPlus || rawLocal, 0);
  }

  return cleanedTokens.map((tok, idx) => formatNameToken(tok, idx)).join(' ');
}

function cleanDisplayCandidate(candidate: string, localPart: string): string {
  const clean = candidate.trim().replace(/^["']+|["']+$/g, '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.includes('@')) return '';
  if (localPart && clean.toLowerCase() === localPart.toLowerCase()) return '';
  return clean;
}

export function parseEmailProfileInput(raw: string): ParsedEmailProfileInput {
  const trimmed = (raw || '').trim();
  let rawEmail = '';
  let explicitDisplayName = '';

  if (trimmed) {
    const angleMatch = trimmed.match(/^(.*?)<([^<>\s]+@[^<>\s]+)>/);
    const parenMatch = !angleMatch ? trimmed.match(/^([^()]+?)\(([^()\s]+@[^()\s]+)\)\s*$/) : null;

    if (angleMatch) {
      rawEmail = angleMatch[2].trim();
      const lp = rawEmail.split('@')[0] || '';
      explicitDisplayName = cleanDisplayCandidate(angleMatch[1], lp);
    } else if (parenMatch) {
      rawEmail = parenMatch[2].trim();
      const lp = rawEmail.split('@')[0] || '';
      explicitDisplayName = cleanDisplayCandidate(parenMatch[1], lp);
    } else {
      const bareMatch = trimmed.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
      if (bareMatch) {
        rawEmail = bareMatch[1].trim();
        const leading = trimmed.slice(0, bareMatch.index).trim();
        const trailing = trimmed.slice((bareMatch.index || 0) + bareMatch[0].length).trim();
        const lp = rawEmail.split('@')[0] || '';
        explicitDisplayName = cleanDisplayCandidate(leading || trailing, lp);
      }
    }
  }

  const email = normalizeEmail(rawEmail);
  const [localPart = '', domain = ''] = email.includes('@') ? email.split('@') : ['', ''];
  const derivedName = explicitDisplayName || deriveProfileNameFromEmail(email);
  const isCorporateDomain = Boolean(domain && !GENERIC_WEBMAIL_DOMAINS.has(domain));

  let inferredOrg = '';
  if (isCorporateDomain && domain) {
    const primaryLabel = domain.split('.')[0] || '';
    inferredOrg = primaryLabel
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part, idx) => formatNameToken(part, idx))
      .join(' ');
  }

  return {
    email,
    explicitDisplayName,
    derivedName,
    domain,
    isCorporateDomain,
    inferredOrg,
    localPart,
  };
}

export function looksLikeRawEmailHandle(fullName: string, email?: string | null): boolean {
  const nameTrim = (fullName || '').trim();
  if (!nameTrim) return true;
  if (nameTrim.includes('@')) return true;

  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !cleanEmail.includes('@')) return false;

  const localPart = (cleanEmail.split('@')[0] || '').replace(/\+.*$/, '').toLowerCase();
  const nameLow = nameTrim.toLowerCase();

  if (nameLow === localPart) return true;

  if (!nameTrim.includes(' ')) {
    const compactLocal = localPart.replace(/[._-]+/g, '').replace(/\d+$/g, '');
    const compactName = nameLow.replace(/[._-]+/g, '').replace(/\d+$/g, '');
    if (compactName && compactLocal && compactName === compactLocal) {
      return true;
    }
    if (
      localPart.startsWith(nameLow) &&
      (/^[a-z0-9._-]+$/.test(nameTrim) || /\d$/.test(localPart))
    ) {
      return true;
    }
  }

  return false;
}
