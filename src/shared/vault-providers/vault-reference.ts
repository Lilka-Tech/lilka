import type { WebLoginCandidate } from './vault-provider.types';

const KNOWN_VAULT_SCHEMES = ['op://', 'bw://', 'doppler://', 'keychain://'] as const;
export type KnownVaultScheme = (typeof KNOWN_VAULT_SCHEMES)[number];

export interface ParsedOnePasswordReference {
  vault: string;
  item: string;
  section?: string;
  field: string;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: Security check must reject ASCII control characters in vault URIs.
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const TEMPLATE_INJECTION_PATTERN = /\{\{|\}\}/;

const TWO_PART_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.br',
  'org.br',
  'net.br',
  'gov.br',
  'com.au',
  'net.au',
  'org.au',
  'co.jp',
  'co.nz',
  'co.in',
  'com.mx',
  'com.ar',
]);

function hasUnsafeReferenceChars(value: string): boolean {
  return CONTROL_CHAR_PATTERN.test(value) || TEMPLATE_INJECTION_PATTERN.test(value);
}

export function parseOnePasswordReference(raw: string): ParsedOnePasswordReference | null {
  const ref = raw.trim();
  if (!ref.startsWith('op://') || hasUnsafeReferenceChars(ref)) return null;
  const withoutQuery = ref.slice('op://'.length).split('?')[0] ?? '';
  const segments = withoutQuery.split('/').map((part) => part.trim());
  if (segments.length !== 3 && segments.length !== 4) return null;
  if (segments.some((part) => part.length === 0 || part === '.' || part === '..')) return null;

  if (segments.length === 3) {
    return { vault: segments[0], item: segments[1], field: segments[2] };
  }
  return { vault: segments[0], item: segments[1], section: segments[2], field: segments[3] };
}

export function validateVaultReference(raw: string): { valid: true; scheme: KnownVaultScheme } | { valid: false; reason: string } {
  const ref = raw.trim();
  if (!ref) return { valid: false, reason: 'Vault reference cannot be empty.' };
  if (hasUnsafeReferenceChars(ref)) {
    return { valid: false, reason: 'Vault reference contains invalid control or template characters.' };
  }

  const matchedScheme = KNOWN_VAULT_SCHEMES.find((scheme) => ref.startsWith(scheme));
  if (!matchedScheme) {
    return { valid: false, reason: `Vault reference must start with one of: ${KNOWN_VAULT_SCHEMES.join(', ')}.` };
  }

  if (matchedScheme === 'op://') {
    if (!parseOnePasswordReference(ref)) {
      return { valid: false, reason: '1Password reference must match op://<vault>/<item>/<field> or op://<vault>/<item>/<section>/<field>.' };
    }
    return { valid: true, scheme: matchedScheme };
  }

  const remainder = ref.slice(matchedScheme.length).trim();
  if (!remainder) {
    return { valid: false, reason: `Vault reference for ${matchedScheme} must include a target path.` };
  }
  return { valid: true, scheme: matchedScheme };
}

export function formatOnePasswordReference(vault: string, item: string, field: string, section?: string): string {
  const clean = (part: string) => part.trim().replaceAll('/', ' ').trim();
  const segments = [clean(vault), clean(item), ...(section?.trim() ? [clean(section)] : []), clean(field)];
  if (segments.some((part) => part.length === 0)) {
    throw new Error('Cannot format 1Password reference with empty path segments.');
  }
  return `op://${segments.join('/')}`;
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

function parseSafePageUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed;
    if (parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname)) return parsed;
    return null;
  } catch {
    return null;
  }
}

function parseCandidateHost(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withProtocol = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname))) {
      return null;
    }
    return parsed.hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    return null;
  }
}

function isIpOrLoopback(hostname: string): boolean {
  if (isLoopbackHost(hostname)) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  return hostname.includes(':');
}

function registrableDomain(hostname: string): string | null {
  const clean = hostname.toLowerCase().replace(/\.+$/, '');
  if (!clean || isIpOrLoopback(clean)) return null;
  const labels = clean.split('.').filter(Boolean);
  if (labels.length < 2) return null;
  const lastTwo = labels.slice(-2).join('.');
  if (TWO_PART_PUBLIC_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join('.');
  }
  return lastTwo;
}

/**
 * Matches a page URL against candidate login URLs securely:
 * - Requires `https:` or loopback `http:` (`localhost`, `127.0.0.1`, `[::1]`).
 * - Returns 100 for exact hostname match, 70 for valid subdomain relationship,
 *   40 for same registrable domain (eTLD+1), and 0 otherwise.
 * - Never matches substrings (e.g. `evil-github.com` will NOT match `github.com`).
 */
function scoreCandidateHost(pageHost: string, pageRoot: string | null, candidateHost: string): number {
  if (pageHost === candidateHost) return 100;
  if (isIpOrLoopback(pageHost) || isIpOrLoopback(candidateHost)) return 0;
  if (pageHost.endsWith(`.${candidateHost}`) || candidateHost.endsWith(`.${pageHost}`)) return 70;
  const candidateRoot = registrableDomain(candidateHost);
  return pageRoot && candidateRoot && pageRoot === candidateRoot ? 40 : 0;
}

export function matchLoginUrl(pageUrl: string, candidateUrls: string[]): number {
  const parsedPage = parseSafePageUrl(pageUrl);
  if (!parsedPage) return 0;
  const pageHost = parsedPage.hostname.toLowerCase().replace(/\.+$/, '');
  if (!pageHost) return 0;
  const pageRoot = registrableDomain(pageHost);
  let bestScore = 0;
  for (const rawCandidate of candidateUrls) {
    const candidateHost = parseCandidateHost(rawCandidate);
    if (!candidateHost) continue;
    bestScore = Math.max(bestScore, scoreCandidateHost(pageHost, pageRoot, candidateHost));
    if (bestScore === 100) return 100;
  }
  return bestScore;
}

export function filterAndRankLoginCandidates(pageUrl: string, candidates: WebLoginCandidate[], searchQuery?: string): WebLoginCandidate[] {
  const query = searchQuery?.trim().toLowerCase() ?? '';
  const scored = candidates.map((candidate) => ({
    ...candidate,
    matchScore: matchLoginUrl(pageUrl, candidate.urls),
  }));

  if (query) {
    return scored
      .filter((item) => {
        const haystack = [item.title, item.username, item.vaultName, ...item.urls].join(' ').toLowerCase();
        return haystack.includes(query);
      })
      .sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0) || a.title.localeCompare(b.title));
  }

  return scored.filter((item) => (item.matchScore ?? 0) > 0).sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0) || a.title.localeCompare(b.title));
}
