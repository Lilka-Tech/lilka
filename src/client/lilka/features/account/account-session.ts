export const MOCK_USER_STORAGE_KEY = 'lilka:mock-user';
export const MOCK_API_CONNECTION_STORAGE_KEY = 'lilka:mock-api-connection';

export interface MockUser {
  email: string;
  name: string;
}

export interface MockApiConnection {
  connected: boolean;
  endpoint: string;
  tokenPreview: string;
  connectedAt: string;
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

export function readMockUser(): MockUser | null {
  const user = readJson<MockUser>(MOCK_USER_STORAGE_KEY);
  if (!user?.email || !user.name) return null;
  return user;
}

export function saveMockUser(user: MockUser | null) {
  writeJson(MOCK_USER_STORAGE_KEY, user);
}

export function readMockApiConnection(): MockApiConnection | null {
  const connection = readJson<MockApiConnection>(MOCK_API_CONNECTION_STORAGE_KEY);
  if (!connection?.endpoint) return null;
  return connection;
}

export function saveMockApiConnection(connection: MockApiConnection | null) {
  writeJson(MOCK_API_CONNECTION_STORAGE_KEY, connection);
}

export function tokenPreview(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}
