import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { normalizeEmail } from './constants';
import { db } from './db';
import {
  EMAIL_PROFILE_SOURCE_LABELS,
  type EmailProfileSource,
  looksLikeRawEmailHandle,
  parseEmailProfileInput,
} from './email-profile';
import { extractJsonBlock, FAST_GEMINI_MODEL, normalizeGeminiModel } from './gemini';

export interface ResolvedEmailProfile {
  email: string;
  full_name: string;
  preferred_resume_name: string;
  location?: string;
  role_title?: string;
  linkedin_url?: string;
  portfolio_url?: string;
  phone?: string;
  bio_note?: string;
  inferred_org?: string;
  source: EmailProfileSource;
  source_label: string;
  note: string;
}

interface GravatarData {
  displayName?: string;
  location?: string;
  bio?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
}

async function fetchGravatarProfile(email: string): Promise<GravatarData | null> {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !cleanEmail.includes('@')) return null;

  const hash = crypto.createHash('md5').update(cleanEmail).digest('hex');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  try {
    const res = await fetch(`https://gravatar.com/${hash}.json`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      entry?: Array<{
        displayName?: string;
        preferredUsername?: string;
        currentLocation?: string;
        aboutMe?: string;
        name?: { formatted?: string; givenName?: string; familyName?: string };
        urls?: Array<{ value?: string; title?: string }>;
        accounts?: Array<{ domain?: string; url?: string; display?: string; shortname?: string }>;
      }>;
    };

    const entry = json?.entry?.[0];
    if (!entry) return null;

    const formattedFull = [entry.name?.givenName, entry.name?.familyName]
      .filter(Boolean)
      .join(' ')
      .trim();
    const rawName = (entry.name?.formatted || entry.displayName || formattedFull || '').trim();
    const displayName =
      rawName && !looksLikeRawEmailHandle(rawName, cleanEmail) ? rawName : undefined;

    let linkedinUrl: string | undefined;
    let portfolioUrl: string | undefined;

    for (const acc of entry.accounts || []) {
      const url = (acc.url || '').trim();
      if (!url) continue;
      if (url.toLowerCase().includes('linkedin.com') && !linkedinUrl) {
        linkedinUrl = url;
      } else if (!portfolioUrl) {
        portfolioUrl = url;
      }
    }

    for (const u of entry.urls || []) {
      const url = (u.value || '').trim();
      if (!url) continue;
      if (url.toLowerCase().includes('linkedin.com') && !linkedinUrl) {
        linkedinUrl = url;
      } else if (!portfolioUrl) {
        portfolioUrl = url;
      }
    }

    const location = (entry.currentLocation || '').trim() || undefined;
    const bio = (entry.aboutMe || '').trim() || undefined;

    if (!displayName && !location && !bio && !linkedinUrl && !portfolioUrl) {
      return null;
    }

    return {
      displayName,
      location,
      bio,
      linkedinUrl,
      portfolioUrl,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function lcsLength(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  return dp[m][n];
}

function isValidSegmentedName(handleLetters: string, segmented: string): boolean {
  const clean = segmented.trim();
  if (!clean || clean.includes('@') || /\d/.test(clean)) return false;
  const candidateLetters = clean.toLowerCase().replace(/[^a-z]/g, '');
  if (!candidateLetters || candidateLetters.length < 3) return false;
  if (candidateLetters.length > handleLetters.length) return false;
  if (candidateLetters.length < Math.floor(handleLetters.length * 0.7)) return false;
  const matched = lcsLength(candidateLetters, handleLetters);
  return matched / candidateLetters.length >= 0.85;
}

async function segmentConcatenatedHandleWithGemini(
  apiKey: string,
  model: string,
  items: Array<{ email: string; localPart: string }>
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!apiKey.trim() || items.length === 0) return out;

  try {
    const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
    const resolvedModel = normalizeGeminiModel(model || FAST_GEMINI_MODEL);

    // Process in chunks of 25
    for (let i = 0; i < items.length; i += 25) {
      const slice = items.slice(i, i + 25);
      const prompt = `Split and capitalize human names from concatenated email usernames.
STRICT RULES:
1. ONLY insert spaces and capitalize letters ALREADY present in each username.
2. NEVER invent missing names, middle initials, surnames, titles, or letters not already inside the username.
3. Strip trailing/leading numbers. Keep Filipino/Spanish compound surnames properly spaced (e.g. "deguzman" -> "De Guzman", "delacruz" -> "Dela Cruz") if those exact letters appear in the handle.
4. If the username cannot be clearly separated into readable name parts, return it cleanly capitalized without adding extra letters.

Return ONLY valid JSON array of objects: [{"email": "...", "segmented_name": "..."}]

Usernames:
${slice.map((it) => `- ${it.email} (local_part: "${it.localPart}")`).join('\n')}`;

      const response = await ai.models.generateContent({
        model: resolvedModel,
        contents: prompt,
      });

      const rawText = response.text || '';
      const parsed = extractJsonBlock<Array<{ email?: string; segmented_name?: string }>>(rawText);
      if (!Array.isArray(parsed)) continue;

      const byEmail = new Map(slice.map((s) => [s.email.toLowerCase(), s.localPart]));
      for (const row of parsed) {
        const em = normalizeEmail(row.email);
        const rawHandle = byEmail.get(em);
        const seg = (row.segmented_name || '').trim().replace(/\s+/g, ' ');
        if (!em || !rawHandle || !seg) continue;
        const handleLetters = rawHandle.replace(/\+.*$/, '').toLowerCase().replace(/[^a-z]/g, '');
        if (handleLetters && isValidSegmentedName(handleLetters, seg)) {
          out.set(em, seg);
        }
      }
    }
  } catch {
    // Graceful fallback to deterministic parsing on AI timeout or quota issue
  }

  return out;
}

export async function resolveEmailProfilesBatch(
  emailInputs: string[],
  options: { useAi?: boolean } = {}
): Promise<Map<string, ResolvedEmailProfile>> {
  const results = new Map<string, ResolvedEmailProfile>();
  const parsedEntries = emailInputs
    .map((raw) => parseEmailProfileInput(raw))
    .filter((p) => Boolean(p.email));

  if (parsedEntries.length === 0) return results;

  // Deduplicate by email while keeping explicit display name if any entry had one
  const byEmail = new Map<string, ReturnType<typeof parseEmailProfileInput>>();
  for (const p of parsedEntries) {
    const existing = byEmail.get(p.email);
    if (!existing || (!existing.explicitDisplayName && p.explicitDisplayName)) {
      byEmail.set(p.email, p);
    }
  }

  const [inboundEmails, contacts, teamMembers, settings] = await Promise.all([
    db.listInboundEmails().catch(() => []),
    db.listContacts().catch(() => []),
    db.listTeamMembers().catch(() => []),
    db.getSettings().catch(() => null),
  ]);

  const inboundNameByEmail = new Map<string, { name: string; subject?: string }>();
  for (const mail of inboundEmails) {
    const fromEm = normalizeEmail(mail.from_email);
    const fromNm = (mail.from_name || '').trim();
    if (fromEm && fromNm && !looksLikeRawEmailHandle(fromNm, fromEm)) {
      inboundNameByEmail.set(fromEm, { name: fromNm, subject: mail.subject });
    }
    const toParsed = parseEmailProfileInput(mail.to_email || '');
    if (
      toParsed.email &&
      toParsed.explicitDisplayName &&
      !inboundNameByEmail.has(toParsed.email)
    ) {
      inboundNameByEmail.set(toParsed.email, { name: toParsed.explicitDisplayName });
    }
    for (const ccItem of mail.cc || []) {
      const ccParsed = parseEmailProfileInput(ccItem);
      if (
        ccParsed.email &&
        ccParsed.explicitDisplayName &&
        !inboundNameByEmail.has(ccParsed.email)
      ) {
        inboundNameByEmail.set(ccParsed.email, { name: ccParsed.explicitDisplayName });
      }
    }
  }

  const contactByEmail = new Map(
    contacts
      .filter((c) => c.email)
      .map((c) => [normalizeEmail(c.email), c])
  );

  const teamByEmail = new Map(
    teamMembers
      .filter((tm) => tm.email)
      .map((tm) => [normalizeEmail(tm.email), tm])
  );

  const needExternalLookup: Array<ReturnType<typeof parseEmailProfileInput>> = [];

  for (const parsed of byEmail.values()) {
    const email = parsed.email;

    if (parsed.explicitDisplayName) {
      results.set(email, {
        email,
        full_name: parsed.explicitDisplayName,
        preferred_resume_name: parsed.explicitDisplayName,
        inferred_org: parsed.inferredOrg || undefined,
        source: 'email_header',
        source_label: EMAIL_PROFILE_SOURCE_LABELS.email_header,
        note: `Extracted display name "${parsed.explicitDisplayName}" from email address.`,
      });
      continue;
    }

    const mailHit = inboundNameByEmail.get(email);
    const contactHit = contactByEmail.get(email);
    const teamHit = teamByEmail.get(email);

    if (mailHit?.name) {
      results.set(email, {
        email,
        full_name: mailHit.name,
        preferred_resume_name: mailHit.name,
        role_title: contactHit?.role?.trim() || undefined,
        linkedin_url: contactHit?.linkedin_url?.trim() || undefined,
        phone: (contactHit?.phone || contactHit?.whatsapp || '').trim() || undefined,
        inferred_org: parsed.inferredOrg || undefined,
        source: 'workspace_mail',
        source_label: EMAIL_PROFILE_SOURCE_LABELS.workspace_mail,
        note: `Matched display name "${mailHit.name}" from ACES Workspace inbound email history.`,
      });
      continue;
    }

    if (contactHit?.full_name?.trim() && !looksLikeRawEmailHandle(contactHit.full_name, email)) {
      const nm = contactHit.full_name.trim();
      results.set(email, {
        email,
        full_name: nm,
        preferred_resume_name: nm,
        role_title: contactHit.role?.trim() || undefined,
        linkedin_url: contactHit.linkedin_url?.trim() || undefined,
        phone: (contactHit.phone || contactHit.whatsapp || '').trim() || undefined,
        inferred_org: parsed.inferredOrg || undefined,
        source: 'workspace_contact',
        source_label: EMAIL_PROFILE_SOURCE_LABELS.workspace_contact,
        note: `Matched contact profile "${nm}" from Workspace CRM contacts.`,
      });
      continue;
    }

    if (teamHit?.full_name?.trim() && !looksLikeRawEmailHandle(teamHit.full_name, email)) {
      const nm = teamHit.full_name.trim();
      results.set(email, {
        email,
        full_name: nm,
        preferred_resume_name: nm,
        role_title: teamHit.title?.trim() || undefined,
        inferred_org: parsed.inferredOrg || undefined,
        source: 'workspace_team',
        source_label: EMAIL_PROFILE_SOURCE_LABELS.workspace_team,
        note: `Matched team member "${nm}" (${teamHit.title || teamHit.role}).`,
      });
      continue;
    }

    needExternalLookup.push(parsed);
  }

  // Query Gravatar with small concurrency cap (6 at a time)
  const unresolvedForAi: Array<{ email: string; localPart: string }> = [];
  for (let i = 0; i < needExternalLookup.length; i += 6) {
    const batch = needExternalLookup.slice(i, i + 6);
    const gravatarResults = await Promise.all(
      batch.map((p) => fetchGravatarProfile(p.email).then((data) => ({ parsed: p, data })))
    );

    for (const { parsed, data } of gravatarResults) {
      if (data?.displayName) {
        results.set(parsed.email, {
          email: parsed.email,
          full_name: data.displayName,
          preferred_resume_name: data.displayName,
          location: data.location,
          linkedin_url: data.linkedinUrl,
          portfolio_url: data.portfolioUrl,
          bio_note: data.bio,
          inferred_org: parsed.inferredOrg || undefined,
          source: 'gravatar',
          source_label: EMAIL_PROFILE_SOURCE_LABELS.gravatar,
          note: `Pulled public Gravatar profile "${data.displayName}" for ${parsed.email}.`,
        });
      } else {
        // Carry over non-name Gravatar metadata if available
        const localNoTag = parsed.localPart.replace(/\+.*$/, '');
        const strippedLetters = localNoTag.replace(/\d+/g, '');
        const isUnbrokenConcatHandle =
          !/[._\-\s]/.test(strippedLetters) && strippedLetters.length >= 6;
        if (isUnbrokenConcatHandle) {
          unresolvedForAi.push({ email: parsed.email, localPart: parsed.localPart });
        }
        results.set(parsed.email, {
          email: parsed.email,
          full_name: parsed.derivedName,
          preferred_resume_name: parsed.derivedName,
          location: data?.location,
          linkedin_url: data?.linkedinUrl,
          portfolio_url: data?.portfolioUrl,
          bio_note: data?.bio,
          inferred_org: parsed.inferredOrg || undefined,
          source: 'email_handle',
          source_label: EMAIL_PROFILE_SOURCE_LABELS.email_handle,
          note: `Derived profile name "${parsed.derivedName}" from email username (${parsed.email}).`,
        });
      }
    }
  }

  // Upgrade concatenated handles via Gemini if configured and enabled
  if (options.useAi !== false && unresolvedForAi.length > 0 && settings?.gemini_api_key?.trim()) {
    const aiMap = await segmentConcatenatedHandleWithGemini(
      settings.gemini_api_key,
      settings.gemini_model || FAST_GEMINI_MODEL,
      unresolvedForAi
    );
    for (const [email, segName] of aiMap.entries()) {
      const existing = results.get(email);
      if (existing && segName.includes(' ')) {
        results.set(email, {
          ...existing,
          full_name: segName,
          preferred_resume_name: segName,
          source: 'email_handle_ai',
          source_label: EMAIL_PROFILE_SOURCE_LABELS.email_handle_ai,
          note: `Segmented name "${segName}" from concatenated email username (${email}).`,
        });
      }
    }
  }

  return results;
}

export async function resolveEmailProfileServer(
  emailInput: string,
  options: { useAi?: boolean } = {}
): Promise<ResolvedEmailProfile | null> {
  const parsed = parseEmailProfileInput(emailInput);
  if (!parsed.email) return null;
  const map = await resolveEmailProfilesBatch([emailInput], options);
  return map.get(parsed.email) || null;
}
