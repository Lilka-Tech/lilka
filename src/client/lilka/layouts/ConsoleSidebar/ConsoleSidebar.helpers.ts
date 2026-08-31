import type { IconName } from '@/client/lilka/components/atoms/Icon';

export type ConsoleNavId = 'intelligence' | 'knowledge' | 'memory' | 'skills' | 'plugins' | 'mcp' | 'acp' | 'appearance' | 'ai';

export interface ConsoleNavItem {
  id: ConsoleNavId;
  label: string;
  icon: IconName;
}

export const CONSOLE_NAV_ITEMS: readonly ConsoleNavItem[] = [
  { id: 'intelligence', label: 'Intelligence', icon: 'Agents' },
  { id: 'knowledge', label: 'Knowledge', icon: 'Sparkles' },
  { id: 'memory', label: 'Memory', icon: 'Brain' },
  { id: 'skills', label: 'Skills', icon: 'Sparkles' },
  { id: 'plugins', label: 'Plugins', icon: 'Box' },
  { id: 'mcp', label: 'MCP', icon: 'Web' },
  { id: 'acp', label: 'ACP', icon: 'Model' },
  { id: 'appearance', label: 'Appearance', icon: 'Settings' },
  { id: 'ai', label: 'AI', icon: 'Model' },
];

export const CONSOLE_NAV_STORAGE_KEY = 'lilka:consoleNav';
export const DEFAULT_CONSOLE_NAV: ConsoleNavId = 'intelligence';

export const parseConsoleNavFromParam = (value: string | null): ConsoleNavId | null => {
  return isConsoleNavId(value) ? value : null;
};

export const consoleSectionPath = (nav: ConsoleNavId): string => `/console?nav=${nav}`;

const REMOVED_CONSOLE_NAV_IDS = new Set(['browserSessions', 'triggers', 'memories', 'improvements', 'analytics']);

const isConsoleNavId = (value: unknown): value is ConsoleNavId =>
  value === 'skills' ||
  value === 'plugins' ||
  value === 'mcp' ||
  value === 'acp' ||
  value === 'appearance' ||
  value === 'ai' ||
  value === 'memory' ||
  value === 'knowledge' ||
  value === 'intelligence';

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
      raw === 'commands' ||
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
