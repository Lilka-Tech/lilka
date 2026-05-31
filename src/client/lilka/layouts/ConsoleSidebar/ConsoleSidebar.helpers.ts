import type { IconName } from '@/client/lilka/components/atoms/Icon';

export type ConsoleNavId = 'skills' | 'mcp' | 'triggers' | 'commands' | 'memories' | 'improvements' | 'market' | 'appearance' | 'ai';

export interface ConsoleNavItem {
  id: ConsoleNavId;
  label: string;
  icon: IconName;
}

export const CONSOLE_NAV_ITEMS: readonly ConsoleNavItem[] = [
  { id: 'skills', label: 'Skills', icon: 'Sparkles' },
  { id: 'mcp', label: 'MCP', icon: 'Web' },
  { id: 'commands', label: 'Commands', icon: 'Terminal' },
  { id: 'triggers', label: 'Triggers', icon: 'Bolt' },
  { id: 'memories', label: 'Memories', icon: 'Prompt' },
  { id: 'improvements', label: 'Improvements', icon: 'Zap' },
  { id: 'market', label: 'Marketplace', icon: 'Market' },
  { id: 'appearance', label: 'Aparência', icon: 'Settings' },
  { id: 'ai', label: 'AI', icon: 'Model' },
];

export const CONSOLE_NAV_STORAGE_KEY = 'lilka:consoleNav';
export const DEFAULT_CONSOLE_NAV: ConsoleNavId = 'skills';
export const OPEN_COMMAND_PALETTE_EVENT = 'lilka:openCommandPalette';

const isConsoleNavId = (value: unknown): value is ConsoleNavId =>
  value === 'skills' ||
  value === 'mcp' ||
  value === 'triggers' ||
  value === 'commands' ||
  value === 'memories' ||
  value === 'improvements' ||
  value === 'market' ||
  value === 'appearance' ||
  value === 'ai';

export const readStoredConsoleNav = (): ConsoleNavId => {
  try {
    const raw = localStorage.getItem(CONSOLE_NAV_STORAGE_KEY);
    if (raw === 'agencies' || raw === 'agents' || raw === 'remoteAccess' || raw === 'gitStatus') return DEFAULT_CONSOLE_NAV;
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
