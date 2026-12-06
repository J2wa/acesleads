import type { Company, Contact } from './types';

export interface SavedReachOptions {
  contactEmails: Array<{
    contactId?: string;
    email: string;
    name: string;
    role: string;
    isPrimary: boolean;
  }>;
  contactForms: Array<{
    url: string;
    label: string;
  }>;
  linkedinOptions: Array<{
    contactId?: string;
    name: string;
    role: string;
    url: string;
  }>;
  otherChannels: Array<{
    label: string;
    value: string;
    href?: string;
  }>;
  hasEmailOrForm: boolean;
}

const URL_REGEX = /https?:\/\/[^\s<>)"'\]}]+/gi;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const CONTACT_FORM_HINT =
  /\/(contact|contact-us|get-in-touch|inquire|inquiry|demo|request-demo|book-a-demo|sales|partnerships|partner|vendors?|apply|support|talk-to-sales|reach-out)\b|typeform\.com|tally\.so|airtable\.com\/app|forms\.gle|docs\.google\.com\/forms|hubspot\.com|calendly\.com|cal\.com/i;

function cleanTrailingPunct(url: string): string {
  return url.replace(/[.,;:!?]+$/, '');
}

export function normalizeUrlSafe(raw: string): string {
  const trimmed = cleanTrailingPunct((raw || '').trim());
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(trimmed)) return `https://${trimmed}`;
  return '';
}

export function extractCompanyReachOptions(
  company: Company | undefined,
  companyContacts: Contact[]
): SavedReachOptions {
  const emailSeen = new Set<string>();
  const formSeen = new Set<string>();
  const linkedinSeen = new Set<string>();

  const contactEmails: SavedReachOptions['contactEmails'] = [];
  const contactForms: SavedReachOptions['contactForms'] = [];
  const linkedinOptions: SavedReachOptions['linkedinOptions'] = [];
  const otherChannels: SavedReachOptions['otherChannels'] = [];

  const sortedContacts = [...companyContacts].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary)
  );

  for (const ct of sortedContacts) {
    const email = (ct.email || '').trim().toLowerCase();
    if (email && !emailSeen.has(email)) {
      emailSeen.add(email);
      contactEmails.push({
        contactId: ct.id,
        email,
        name: ct.full_name,
        role: ct.role || '',
        isPrimary: ct.is_primary,
      });
    }

    const li = normalizeUrlSafe(ct.linkedin_url || '');
    if (li && !linkedinSeen.has(li.toLowerCase())) {
      linkedinSeen.add(li.toLowerCase());
      linkedinOptions.push({
        contactId: ct.id,
        name: ct.full_name,
        role: ct.role || '',
        url: li,
      });
    }

    if (ct.whatsapp?.trim()) {
      otherChannels.push({
        label: `WhatsApp (${ct.full_name})`,
        value: ct.whatsapp.trim(),
      });
    }
    if (ct.phone?.trim()) {
      otherChannels.push({
        label: `Phone (${ct.full_name})`,
        value: ct.phone.trim(),
      });
    }

    if (ct.notes) {
      extractFormsFromText(ct.notes, formSeen, contactForms);
    }
  }

  if (company?.notes) {
    extractFormsFromText(company.notes, formSeen, contactForms);

    const noteEmails = company.notes.match(EMAIL_REGEX) || [];
    for (const raw of noteEmails) {
      const em = raw.trim().toLowerCase();
      if (!emailSeen.has(em) && !em.endsWith('acesintelligence.xyz')) {
        emailSeen.add(em);
        contactEmails.push({
          email: em,
          name: `${company.name} (from notes)`,
          role: 'Saved in notes',
          isPrimary: false,
        });
      }
    }
  }

  if (company?.source_url && CONTACT_FORM_HINT.test(company.source_url)) {
    const normalized = normalizeUrlSafe(company.source_url);
    if (normalized && !formSeen.has(normalized.toLowerCase())) {
      formSeen.add(normalized.toLowerCase());
      contactForms.push({ url: normalized, label: 'Contact / Source Page' });
    }
  }

  if (company?.instagram_url) {
    const ig = normalizeUrlSafe(company.instagram_url);
    if (ig) otherChannels.push({ label: 'Instagram', value: ig, href: ig });
  }
  if (company?.facebook_url) {
    const fb = normalizeUrlSafe(company.facebook_url);
    if (fb) otherChannels.push({ label: 'Facebook', value: fb, href: fb });
  }
  if (company?.x_url) {
    const xUrl = normalizeUrlSafe(company.x_url);
    if (xUrl) otherChannels.push({ label: 'X (Twitter)', value: xUrl, href: xUrl });
  }

  return {
    contactEmails,
    contactForms,
    linkedinOptions,
    otherChannels,
    hasEmailOrForm: contactEmails.length > 0 || contactForms.length > 0,
  };
}

function extractFormsFromText(
  text: string,
  seen: Set<string>,
  out: Array<{ url: string; label: string }>
) {
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const explicitMatch = line.match(
      /^\s*(?:contact\s*form|inquiry\s*form|vendor\s*portal|demo\s*form|contact\s*page)(?:\s*\(([^)]+)\))?\s*:\s*(https?:\/\/\S+)/i
    );
    if (explicitMatch) {
      const url = normalizeUrlSafe(explicitMatch[2]);
      if (url && !seen.has(url.toLowerCase())) {
        seen.add(url.toLowerCase());
        out.push({
          url,
          label: explicitMatch[1]?.trim() || 'Contact Form',
        });
      }
      continue;
    }

    const urls = line.match(URL_REGEX) || [];
    for (const raw of urls) {
      const url = normalizeUrlSafe(raw);
      if (url && CONTACT_FORM_HINT.test(url) && !seen.has(url.toLowerCase())) {
        seen.add(url.toLowerCase());
        out.push({ url, label: 'Contact Form' });
      }
    }
  }
}

export function appendContactFormToNotes(
  existingNotes: string,
  formUrl: string,
  label?: string
): string {
  const cleanUrl = normalizeUrlSafe(formUrl);
  if (!cleanUrl) return existingNotes;
  if ((existingNotes || '').toLowerCase().includes(cleanUrl.toLowerCase())) {
    return existingNotes;
  }
  const cleanLabel = label?.trim() && label.trim().toLowerCase() !== 'contact form'
    ? `Contact Form (${label.trim()}): ${cleanUrl}`
    : `Contact Form: ${cleanUrl}`;
  return existingNotes?.trim() ? `${existingNotes.trim()}\n${cleanLabel}` : cleanLabel;
}

export function appendContactMethodToNotes(
  existingNotes: string,
  label: string,
  value: string
): string {
  const cleanVal = (value || '').trim();
  if (!cleanVal) return existingNotes;
  if ((existingNotes || '').toLowerCase().includes(cleanVal.toLowerCase())) {
    return existingNotes;
  }
  const cleanLabel = (label || 'Contact Method').trim();
  const line = `${cleanLabel}: ${cleanVal}`;
  return existingNotes?.trim() ? `${existingNotes.trim()}\n${line}` : line;
}

export function parseMultipleEmails(raw: string): string[] {
  if (!raw) return [];
  const matches = raw.match(EMAIL_REGEX) || [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of matches) {
    const clean = m.trim().toLowerCase();
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

