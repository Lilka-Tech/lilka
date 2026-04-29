import type { IconName } from '@/client/lilka/components/atoms/Icon';

export type ConsoleNavId = 'agencies' | 'agents' | 'skills' | 'triggers' | 'market';

export interface ConsoleNavItem {
  id: ConsoleNavId;
  label: string;
  icon: IconName;
}

export const CONSOLE_NAV_ITEMS: readonly ConsoleNavItem[] = [
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
  { id: 'agents', label: 'Agentes', icon: 'Agents' },
  { id: 'skills', label: 'Skills', icon: 'Sparkles' },
  { id: 'triggers', label: 'Triggers', icon: 'Bolt' },
  { id: 'market', label: 'Marketplace', icon: 'Market' },
];

export const CONSOLE_NAV_STORAGE_KEY = 'lilka:consoleNav';
export const CONSOLE_NAV_MENU_OPEN_STORAGE_KEY = 'lilka:consoleNavMenuOpen';
export const SELECTED_AGENCY_STORAGE_KEY = 'lilka:selectedAgencyId';
export const DEFAULT_CONSOLE_NAV: ConsoleNavId = 'agencies';
export const OPEN_COMMAND_PALETTE_EVENT = 'lilka:openCommandPalette';
export const OPEN_SETTINGS_EVENT = 'lilka:openSettings';
export const OPEN_NEW_AGENCY_EVENT = 'lilka:openNewAgency';

const isConsoleNavId = (value: unknown): value is ConsoleNavId =>
  value === 'agencies' || value === 'agents' || value === 'skills' || value === 'triggers' || value === 'market';

export const readStoredConsoleNav = (): ConsoleNavId => {
  try {
    const raw = localStorage.getItem(CONSOLE_NAV_STORAGE_KEY);
    return isConsoleNavId(raw) ? raw : DEFAULT_CONSOLE_NAV;
  } catch {
    return DEFAULT_CONSOLE_NAV;
  }
};

export const writeStoredConsoleNav = (id: ConsoleNavId): void => {
  try {
    localStorage.setItem(CONSOLE_NAV_STORAGE_KEY, id);
  } catch {
    /* ignore */
  }
};

export const readStoredConsoleNavMenuOpen = (): boolean => {
  try {
    return localStorage.getItem(CONSOLE_NAV_MENU_OPEN_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
};

export const writeStoredConsoleNavMenuOpen = (open: boolean): void => {
  try {
    localStorage.setItem(CONSOLE_NAV_MENU_OPEN_STORAGE_KEY, String(open));
  } catch {
    /* ignore */
  }
};

export const readStoredSelectedAgencyId = (): string | null => {
  try {
    return localStorage.getItem(SELECTED_AGENCY_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const writeStoredSelectedAgencyId = (id: string | null): void => {
  try {
    if (id === null) localStorage.removeItem(SELECTED_AGENCY_STORAGE_KEY);
    else localStorage.setItem(SELECTED_AGENCY_STORAGE_KEY, id);
  } catch {
    /* ignore */
  }
};

/** Initials helper. Falls back to "YN" when no profile name is available. */
export const initialsFromName = (name: string | null | undefined): string => {
  if (!name) return 'YN';
  const tokens = name.trim().split(/\s+/u).filter(Boolean);
  if (tokens.length === 0) return 'YN';
  if (tokens.length === 1) {
    return (tokens[0]?.slice(0, 2) ?? 'YN').toUpperCase();
  }
  const first = tokens[0]?.[0] ?? '';
  const last = tokens[tokens.length - 1]?.[0] ?? '';
  const result = `${first}${last}`.toUpperCase();
  return result || 'YN';
};
