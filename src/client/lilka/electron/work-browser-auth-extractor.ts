import type { Session, WebContents } from 'electron';
import { checkWorkBrowserAgentPolicy, extractDomainFromInput, matchesDomainRule } from './work-browser-profile-store';
import { listWorkBrowserNetworkRequests } from './work-browser-telemetry';

const JWT_EXACT_REGEX = /^[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}$/;
const AUTH_KEY_PATTERN = /token|jwt|auth|session|sid|bearer|access_token|id_token|refresh_token|csrf|xsrf|apikey|api_key/i;

export type ExtractedAuthToken = {
  source: 'cookie' | 'localStorage' | 'sessionStorage' | 'network_header';
  originOrDomain: string;
  key: string;
  format: 'jwt' | 'bearer' | 'session_cookie' | 'opaque';
  value?: string;
  maskedValue: string;
  httpOnly?: boolean;
  secure?: boolean;
  jwtHeader?: Record<string, unknown>;
  jwtPayload?: Record<string, unknown>;
  isExpired?: boolean;
  expiresAt?: string;
};

export function maskSecretValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 12) return `${trimmed.slice(0, 3)}***`;
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-4)}`;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4);
    const decoded = Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function decodeJwt(raw: string): {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  isExpired?: boolean;
  expiresAt?: string;
} | null {
  const cleaned = raw.trim().replace(/^Bearer\s+/i, '');
  if (!JWT_EXACT_REGEX.test(cleaned)) return null;
  const [headerSeg, payloadSeg] = cleaned.split('.');
  const header = decodeBase64UrlJson(headerSeg);
  const payload = decodeBase64UrlJson(payloadSeg);
  if (!header || !payload) return null;
  if (typeof header.alg !== 'string' && typeof header.typ !== 'string') return null;

  let isExpired: boolean | undefined;
  let expiresAt: string | undefined;
  if (typeof payload.exp === 'number' && Number.isFinite(payload.exp)) {
    const expMs = payload.exp * 1000;
    expiresAt = new Date(expMs).toISOString();
    isExpired = expMs <= Date.now();
  }
  return { header, payload, ...(isExpired !== undefined ? { isExpired } : {}), ...(expiresAt ? { expiresAt } : {}) };
}

export function findNestedTokensInJsonValue(rawValue: string, parentKey: string): Array<{ key: string; value: string; jwt: ReturnType<typeof decodeJwt> }> {
  const trimmed = rawValue.trim();
  if (!trimmed) return [];
  const directJwt = decodeJwt(trimmed);
  if (directJwt) return [{ key: parentKey, value: trimmed.replace(/^Bearer\s+/i, ''), jwt: directJwt }];

  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    if (AUTH_KEY_PATTERN.test(parentKey) && trimmed.length >= 8) {
      return [{ key: parentKey, value: trimmed, jwt: null }];
    }
    return [];
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const found: Array<{ key: string; value: string; jwt: ReturnType<typeof decodeJwt> }> = [];
    const walk = (node: unknown, path: string, depth: number) => {
      if (depth > 5 || found.length >= 25) return;
      if (typeof node === 'string') {
        const jwt = decodeJwt(node);
        if (jwt) {
          found.push({ key: path, value: node.trim().replace(/^Bearer\s+/i, ''), jwt });
        } else if (AUTH_KEY_PATTERN.test(path) && node.trim().length >= 8) {
          found.push({ key: path, value: node.trim(), jwt: null });
        }
        return;
      }
      if (Array.isArray(node)) {
        for (let i = 0; i < Math.min(node.length, 20); i++) walk(node[i], `${path}[${i}]`, depth + 1);
        return;
      }
      if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`, depth + 1);
      }
    };
    walk(parsed, parentKey, 0);
    return found;
  } catch {
    return AUTH_KEY_PATTERN.test(parentKey) && trimmed.length >= 8 ? [{ key: parentKey, value: trimmed, jwt: null }] : [];
  }
}

export function isDomainMatchingFilter(candidate: string, filterDomain?: string): boolean {
  if (!filterDomain) return true;
  const host = extractDomainFromInput(candidate);
  const rule = extractDomainFromInput(filterDomain);
  if (!host || !rule) return false;
  return matchesDomainRule(host, rule);
}

export async function extractWorkBrowserAuthTokens(
  projectId: string,
  targetSession: Session,
  options: {
    url?: string;
    domain?: string;
    webContents?: WebContents | null;
    includeValues?: boolean;
    sources?: Array<'cookie' | 'localStorage' | 'sessionStorage' | 'network_header'>;
    baseDir?: string;
  } = {},
): Promise<{ tokens: ExtractedAuthToken[]; inspectedSources: string[]; activeTabUrl?: string }> {
  const includeValues = options.includeValues !== false;
  const activeSources = new Set(options.sources ?? ['cookie', 'localStorage', 'sessionStorage', 'network_header']);
  const filterDomain = options.domain ?? (options.url ? (extractDomainFromInput(options.url) ?? undefined) : undefined);

  const tokens: ExtractedAuthToken[] = [];
  const seen = new Set<string>();
  const inspectedSources: string[] = [];

  const pushToken = (token: ExtractedAuthToken) => {
    const policy = checkWorkBrowserAgentPolicy(projectId, token.originOrDomain, options.baseDir);
    if (!policy.allowed) return;
    const dedupeKey = `${token.source}|${token.originOrDomain}|${token.key}|${token.maskedValue}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    tokens.push(token);
  };

  if (activeSources.has('cookie') && targetSession.cookies) {
    inspectedSources.push('cookie');
    const cookies = await targetSession.cookies.get(options.url ? { url: options.url } : {});
    for (const cookie of cookies) {
      if (!cookie.domain || !cookie.name || !cookie.value) continue;
      if (!isDomainMatchingFilter(cookie.domain, filterDomain)) continue;
      const jwt = decodeJwt(cookie.value);
      const isAuthLike = Boolean(jwt) || AUTH_KEY_PATTERN.test(cookie.name) || cookie.httpOnly;
      if (!isAuthLike) continue;
      const expiresAt = cookie.expirationDate ? new Date(cookie.expirationDate * 1000).toISOString() : undefined;
      pushToken({
        source: 'cookie',
        originOrDomain: cookie.domain,
        key: cookie.name,
        format: jwt ? 'jwt' : 'session_cookie',
        ...(includeValues ? { value: cookie.value } : {}),
        maskedValue: maskSecretValue(cookie.value),
        httpOnly: Boolean(cookie.httpOnly),
        secure: Boolean(cookie.secure),
        ...(jwt ? { jwtHeader: jwt.header, jwtPayload: jwt.payload, isExpired: jwt.isExpired, expiresAt: jwt.expiresAt ?? expiresAt } : { expiresAt }),
      });
    }
  }

  let activeTabUrl: string | undefined;
  const wc = options.webContents;
  if (wc && !wc.isDestroyed() && (activeSources.has('localStorage') || activeSources.has('sessionStorage'))) {
    try {
      const currentUrl = wc.getURL();
      activeTabUrl = currentUrl;
      if ((currentUrl.startsWith('http://') || currentUrl.startsWith('https://')) && isDomainMatchingFilter(currentUrl, filterDomain)) {
        const origin = new URL(currentUrl).origin;
        const rawStorage = (await wc.executeJavaScript(
          `(() => {
            const read = (store) => {
              const out = {};
              try {
                for (let i = 0; i < store.length; i++) {
                  const k = store.key(i);
                  if (k !== null) out[k] = String(store.getItem(k) ?? '');
                }
              } catch {}
              return out;
            };
            return { localStorage: read(window.localStorage), sessionStorage: read(window.sessionStorage) };
          })()`,
          true,
        )) as { localStorage?: Record<string, string>; sessionStorage?: Record<string, string> };

        for (const storageKind of ['localStorage', 'sessionStorage'] as const) {
          if (!activeSources.has(storageKind)) continue;
          inspectedSources.push(storageKind);
          for (const [key, rawVal] of Object.entries(rawStorage[storageKind] ?? {})) {
            const matches = findNestedTokensInJsonValue(rawVal, key);
            for (const item of matches) {
              pushToken({
                source: storageKind,
                originOrDomain: origin,
                key: item.key,
                format: item.jwt ? 'jwt' : 'opaque',
                ...(includeValues ? { value: item.value } : {}),
                maskedValue: maskSecretValue(item.value),
                ...(item.jwt
                  ? {
                      jwtHeader: item.jwt.header,
                      jwtPayload: item.jwt.payload,
                      isExpired: item.jwt.isExpired,
                      expiresAt: item.jwt.expiresAt,
                    }
                  : {}),
              });
            }
          }
        }
      }
    } catch {
      /* page may not allow storage access */
    }
  }

  if (activeSources.has('network_header')) {
    inspectedSources.push('network_header');
    const requests = listWorkBrowserNetworkRequests(projectId, { includeAuthHeaders: true, limit: 200 });
    for (const req of requests) {
      if (!req.authHeaders) continue;
      if (!isDomainMatchingFilter(req.url, filterDomain)) continue;
      let origin = req.url;
      try {
        origin = new URL(req.url).origin;
      } catch {
        /* keep url */
      }
      for (const [headerName, headerVal] of Object.entries(req.authHeaders)) {
        const isBearer = /^Bearer\s+/i.test(headerVal);
        const tokenValue = isBearer ? headerVal.replace(/^Bearer\s+/i, '').trim() : headerVal.trim();
        if (!tokenValue) continue;
        const jwt = decodeJwt(tokenValue);
        pushToken({
          source: 'network_header',
          originOrDomain: origin,
          key: headerName,
          format: jwt ? 'jwt' : isBearer ? 'bearer' : 'opaque',
          ...(includeValues ? { value: tokenValue } : {}),
          maskedValue: maskSecretValue(tokenValue),
          ...(jwt
            ? {
                jwtHeader: jwt.header,
                jwtPayload: jwt.payload,
                isExpired: jwt.isExpired,
                expiresAt: jwt.expiresAt,
              }
            : {}),
        });
      }
    }
  }

  return { tokens, inspectedSources, ...(activeTabUrl ? { activeTabUrl } : {}) };
}
