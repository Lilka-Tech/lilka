const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const GOOGLE_SEARCH_BASE = 'https://www.google.com/search?q=';

function hasExplicitUrlScheme(input: string): boolean {
  return /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(input.trim());
}

function isPlausibleHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (/\s/.test(hostname)) return false;
  if (hostname.includes('%20')) return false;
  return true;
}

/** Normalizes user input to an http(s) URL, or null when the value is empty or unsafe. */
export function normalizeWorkBrowserUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (!hasExplicitUrlScheme(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return null;
  if (!isPlausibleHostname(parsed.hostname)) return null;

  return parsed.href;
}

export type WorkBrowserNavigationResolution = { kind: 'navigate'; url: string } | { kind: 'invalid' };

/** Resolves toolbar input to navigation, Google search, or an invalid URL signal. */
export function resolveWorkBrowserNavigationResult(input: string): WorkBrowserNavigationResolution | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const explicit = hasExplicitUrlScheme(trimmed);
  if (!explicit && /\s/.test(trimmed)) {
    return { kind: 'navigate', url: `${GOOGLE_SEARCH_BASE}${encodeURIComponent(trimmed)}` };
  }

  const asUrl = normalizeWorkBrowserUrl(trimmed);
  if (asUrl) return { kind: 'navigate', url: asUrl };

  if (explicit) return { kind: 'invalid' };

  return { kind: 'navigate', url: `${GOOGLE_SEARCH_BASE}${encodeURIComponent(trimmed)}` };
}

/** Resolves toolbar input to a URL: valid http(s) address or a Google search query. */
export function resolveWorkBrowserNavigation(input: string): string | null {
  const result = resolveWorkBrowserNavigationResult(input);
  if (!result || result.kind === 'invalid') return null;
  return result.url;
}
