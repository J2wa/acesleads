export function isHostedProduction(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
}

function isAllowedHttpsHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'acesintelligence.xyz' ||
    lower.endsWith('.acesintelligence.xyz') ||
    lower.endsWith('.vercel.app')
  );
}

function allowedExplicitOrigins(): Set<string> {
  const raw = (process.env.ACES_ALLOWED_PEER_ORIGINS || '').trim();
  const out = new Set<string>();
  if (!raw) return out;
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        !parsed.search &&
        !parsed.hash &&
        parsed.pathname === '/'
      ) {
        out.add(parsed.origin);
      }
    } catch {
      // Fail closed on malformed allowlist entries.
    }
  }
  return out;
}

/**
 * Validates cross-app service origins for ACES Leads.
 * - Rejects http:// and 127.0.0.1 whenever VERCEL or VERCEL_ENV is set.
 * - Permits http://127.0.0.1:<port> only in non-hosted local dev/tests.
 * - Requires https:// on *.acesintelligence.xyz, *.vercel.app, or an exact
 *   entry in ACES_ALLOWED_PEER_ORIGINS in hosted deployments.
 */
export function parsePeerOrigin(raw: string | undefined): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !== '/'
  ) {
    return null;
  }
  if (!isHostedProduction() && parsed.protocol === 'http:') {
    const portNum = Number(parsed.port);
    if (
      parsed.hostname === '127.0.0.1' &&
      Number.isInteger(portNum) &&
      portNum >= 1 &&
      portNum <= 65535
    ) {
      return parsed.origin;
    }
    return null;
  }
  if (parsed.protocol === 'https:') {
    if (
      isAllowedHttpsHost(parsed.hostname) ||
      allowedExplicitOrigins().has(parsed.origin)
    ) {
      return parsed.origin;
    }
  }
  return null;
}

/**
 * Verifies that a browser Origin header, when present, matches this app's own
 * host and expected scheme (https in hosted mode, http://127.0.0.1:<port> locally).
 */
export function isSameAppOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
    .split(',')[0]
    .trim();
  if (!host) return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.pathname !== '/'
  ) {
    return false;
  }
  if (parsed.host.toLowerCase() !== host.toLowerCase()) {
    return false;
  }
  if (isHostedProduction()) {
    return parsed.protocol === 'https:';
  }
  const proto = (req.headers.get('x-forwarded-proto') || 'http').split(',')[0].trim();
  if (proto === 'https') return parsed.protocol === 'https:';
  return (
    parsed.protocol === 'http:' &&
    /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(parsed.origin)
  );
}
