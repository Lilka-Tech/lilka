import type { IconName } from '@/client/lilka/components/atoms/Icon';

export type ConsoleNavId = 'agencies' | 'agents' | 'skills' | 'tools' | 'mcp' | 'triggers' | 'market' | 'appearance' | 'ai';

export interface ConsoleNavItem {
  id: ConsoleNavId;
  label: string;
  icon: IconName;
}

export const CONSOLE_NAV_ITEMS: readonly ConsoleNavItem[] = [
  { id: 'agencies', label: 'Agências', icon: 'Agency' },
  { id: 'agents', label: 'Agentes', icon: 'Agents' },
  { id: 'skills', label: 'Skills', icon: 'Sparkles' },
  { id: 'tools', label: 'Tools', icon: 'Tool' },
  { id: 'mcp', label: 'MCP', icon: 'Web' },
  { id: 'triggers', label: 'Triggers', icon: 'Bolt' },
  { id: 'market', label: 'Marketplace', icon: 'Market' },
  { id: 'appearance', label: 'Aparência', icon: 'Settings' },
  { id: 'ai', label: 'AI', icon: 'Model' },
];

export const CONSOLE_NAV_STORAGE_KEY = 'lilka:consoleNav';
export const SELECTED_AGENCY_STORAGE_KEY = 'lilka:selectedAgencyId';
export const DEFAULT_CONSOLE_NAV: ConsoleNavId = 'agencies';
export const OPEN_COMMAND_PALETTE_EVENT = 'lilka:openCommandPalette';
export const OPEN_NEW_AGENCY_EVENT = 'lilka:openNewAgency';

const isConsoleNavId = (value: unknown): value is ConsoleNavId =>
  value === 'agencies' ||
  value === 'agents' ||
  value === 'skills' ||
  value === 'tools' ||
  value === 'mcp' ||
  value === 'triggers' ||
  value === 'market' ||
  value === 'appearance' ||
  value === 'ai';

export const readStoredConsoleNav = (): ConsoleNavId => {
  try {
    const raw = localStorage.getItem(CONSOLE_NAV_STORAGE_KEY);
    if (raw === 'settings') return 'appearance';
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
