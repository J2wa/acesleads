export const SCRAPE_TIMEOUT_MESSAGE = 'The scrape exceeded its time limit.';
export const SCRAPE_NETWORK_ERROR_MESSAGE =
  'Network connection failed before reaching the server. Check your internet connection and try again.';

export interface ScrapeClientSuccess<T> {
  ok: true;
  status: number;
  data: T;
}

export interface ScrapeClientFailure {
  ok: false;
  status: number;
  error: string;
  isTimeout: boolean;
  isNetworkError: boolean;
  unconfirmedSave: boolean;
}

export type ScrapeClientResult<T> = ScrapeClientSuccess<T> | ScrapeClientFailure;

export async function parseScrapeResponse<T>(
  res: Response,
  options?: { autoSaveRequested?: boolean }
): Promise<ScrapeClientResult<T>> {
  const autoSaveRequested = Boolean(options?.autoSaveRequested);

  // Handle gateway/function timeout BEFORE attempting JSON.parse
  if (res.status === 504 || res.status === 524) {
    return {
      ok: false,
      status: res.status,
      error: SCRAPE_TIMEOUT_MESSAGE,
      isTimeout: true,
      isNetworkError: false,
      unconfirmedSave: autoSaveRequested,
    };
  }

  let rawText = '';
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      error: `Failed to read response body (HTTP ${res.status}).`,
      isTimeout: false,
      isNetworkError: false,
      unconfirmedSave: autoSaveRequested && res.status >= 500,
    };
  }

  let parsed: (T & { error?: string }) | null = null;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText) as T & { error?: string };
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const serverMsg =
      parsed && typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : res.status === 408
          ? SCRAPE_TIMEOUT_MESSAGE
          : `Request failed with HTTP ${res.status}${res.statusText ? ` (${res.statusText})` : ''}.`;

    return {
      ok: false,
      status: res.status,
      error: serverMsg,
      isTimeout: res.status === 408,
      isNetworkError: false,
      unconfirmedSave: autoSaveRequested && (res.status >= 500 || res.status === 408),
    };
  }

  if (!parsed) {
    return {
      ok: false,
      status: res.status,
      error: 'The server returned an unexpected non-JSON response.',
      isTimeout: false,
      isNetworkError: false,
      unconfirmedSave: autoSaveRequested,
    };
  }

  return {
    ok: true,
    status: res.status,
    data: parsed,
  };
}

export async function postScrapeJson<T>(
  url: string,
  payload: Record<string, unknown>,
  options?: { autoSaveRequested?: boolean; fetchImpl?: typeof fetch }
): Promise<ScrapeClientResult<T>> {
  const fetchFn = options?.fetchImpl || fetch;
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Reserved strictly for failed network connections
    return {
      ok: false,
      status: 0,
      error: SCRAPE_NETWORK_ERROR_MESSAGE,
      isTimeout: false,
      isNetworkError: true,
      unconfirmedSave: Boolean(options?.autoSaveRequested),
    };
  }

  return parseScrapeResponse<T>(res, {
    autoSaveRequested: options?.autoSaveRequested,
  });
}
