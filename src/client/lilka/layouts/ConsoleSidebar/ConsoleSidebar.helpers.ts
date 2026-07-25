import type { IconName } from '@/client/lilka/components/atoms/Icon';

export type ConsoleNavId = 'skills' | 'mcp' | 'acp' | 'commands' | 'appearance' | 'ai';

export interface ConsoleNavItem {
  id: ConsoleNavId;
  label: string;
  icon: IconName;
}

export const CONSOLE_NAV_ITEMS: readonly ConsoleNavItem[] = [
  { id: 'skills', label: 'Skills', icon: 'Sparkles' },
  { id: 'mcp', label: 'MCP', icon: 'Web' },
  { id: 'acp', label: 'ACP', icon: 'Model' },
  { id: 'commands', label: 'Commands', icon: 'Terminal' },
  { id: 'appearance', label: 'Appearance', icon: 'Settings' },
  { id: 'ai', label: 'AI', icon: 'Model' },
];

export const CONSOLE_NAV_STORAGE_KEY = 'lilka:consoleNav';
export const DEFAULT_CONSOLE_NAV: ConsoleNavId = 'skills';

export const parseConsoleNavFromParam = (value: string | null): ConsoleNavId | null => {
  return isConsoleNavId(value) ? value : null;
};

export const consoleSectionPath = (nav: ConsoleNavId): string => `/console?nav=${nav}`;

const REMOVED_CONSOLE_NAV_IDS = new Set(['browserSessions', 'triggers', 'memories', 'improvements', 'analytics']);

const isConsoleNavId = (value: unknown): value is ConsoleNavId =>
  value === 'skills' || value === 'mcp' || value === 'acp' || value === 'commands' || value === 'appearance' || value === 'ai';

export const readStoredConsoleNav = (): ConsoleNavId => {
  try {
    const raw = localStorage.getItem(CONSOLE_NAV_STORAGE_KEY);
    if (
      raw === 'agencies' ||
      raw === 'agents' ||
      raw === 'remoteAccess' ||
      raw === 'gitStatus' ||
      raw === 'market' ||
      raw === 'goals' ||
      (raw && REMOVED_CONSOLE_NAV_IDS.has(raw))
    )
      return DEFAULT_CONSOLE_NAV;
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
