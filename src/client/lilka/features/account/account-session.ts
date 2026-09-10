import { t as uiText } from '@/client/lilka/i18n';
export const MOCK_USER_STORAGE_KEY = 'lilka:mock-user';

export type MockAuthProvider = 'email' | 'google' | 'facebook';

export interface MockUser {
  email: string;
  name: string;
  provider: MockAuthProvider;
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

export function mockUserForProvider(provider: MockAuthProvider): MockUser {
  if (provider === 'google') {
    return {
      name: uiText('account.google.user.5825fc'),
      email: uiText('account.user.gmail.com.2b3e23'),
      provider: 'google',
    };
  }
  if (provider === 'facebook') {
    return {
      name: uiText('account.facebook.user.8802a1'),
      email: uiText('account.user.facebook.com.cf0f92'),
      provider: 'facebook',
    };
  }
  return {
    name: uiText('account.lilka.user.d04ea0'),
    email: 'usuario@lilka.local',
    provider: 'email',
  };
}
