const API_AUTH_SESSION_STORAGE_KEY = 'lilka:api-auth-session';

export interface ApiSessionUser {
  sub: string;
  name: string;
  email: string;
  picture: string | null;
}

export interface ApiAuthSession {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: number;
  refreshTokenExpiresAt: number;
  user: ApiSessionUser;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown | null) {
  try {
    if (value === null) {
      localStorage.removeItem(key);
      return;
    }
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* localStorage may be unavailable */
  }
}

export function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid JWT');
  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const json = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '='));
  return JSON.parse(json) as Record<string, unknown>;
}

export function isJwtExpired(token: string, skewSeconds = 30): boolean {
  try {
    const payload = decodeJwtPayload(token);
    const exp = typeof payload.exp === 'number' ? payload.exp : 0;
    return Date.now() / 1000 >= exp - skewSeconds;
  } catch {
    return true;
  }
}

export function readStoredApiAuthSession(): ApiAuthSession | null {
  const session = readJson<ApiAuthSession>(API_AUTH_SESSION_STORAGE_KEY);
  if (!session?.accessToken || !session.refreshToken || !session.user) return null;

  if (Date.now() >= session.refreshTokenExpiresAt) {
    clearApiAuthSession();
    return null;
  }

  return session;
}

export function saveApiAuthSession(session: ApiAuthSession) {
  writeJson(API_AUTH_SESSION_STORAGE_KEY, session);
}

export function clearApiAuthSession() {
  writeJson(API_AUTH_SESSION_STORAGE_KEY, null);
}

export function buildApiAuthSession(input: {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
  user: ApiSessionUser;
}): ApiAuthSession {
  const now = Date.now();
  return {
    accessToken: input.accessToken,
    refreshToken: input.refreshToken,
    accessTokenExpiresAt: now + input.expiresIn * 1000,
    refreshTokenExpiresAt: now + input.refreshExpiresIn * 1000,
    user: input.user,
  };
}

export function isAccessTokenExpired(session: ApiAuthSession, skewSeconds = 30): boolean {
  return Date.now() >= session.accessTokenExpiresAt - skewSeconds * 1000;
}
