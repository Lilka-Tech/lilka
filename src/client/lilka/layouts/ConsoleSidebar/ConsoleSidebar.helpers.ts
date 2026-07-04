import type { IconName } from '@/client/lilka/components/atoms/Icon';

export type ConsoleNavId =
  | 'skills'
  | 'mcp'
  | 'triggers'
  | 'commands'
  | 'goals'
  | 'browserSessions'
  | 'memories'
  | 'improvements'
  | 'appearance'
  | 'ai'
  | 'analytics';

export interface ConsoleNavItem {
  id: ConsoleNavId;
  label: string;
  icon: IconName;
}

export const CONSOLE_NAV_ITEMS: readonly ConsoleNavItem[] = [
  { id: 'skills', label: 'Habilidades', icon: 'Sparkles' },
  { id: 'mcp', label: 'MCP', icon: 'Web' },
  { id: 'commands', label: 'Comandos', icon: 'Terminal' },
  { id: 'goals', label: 'Metas', icon: 'Flag' },
  { id: 'browserSessions', label: 'Browser', icon: 'Web' },
  { id: 'triggers', label: 'Gatilhos', icon: 'Bolt' },
  { id: 'memories', label: 'Memórias', icon: 'Prompt' },
  { id: 'improvements', label: 'Melhorias', icon: 'Sparkles' },
  { id: 'appearance', label: 'Aparência', icon: 'Settings' },
  { id: 'ai', label: 'AI', icon: 'Model' },
  { id: 'analytics', label: 'Análise', icon: 'Layers' },
];

export const CONSOLE_NAV_STORAGE_KEY = 'lilka:consoleNav';
export const DEFAULT_CONSOLE_NAV: ConsoleNavId = 'skills';
export const OPEN_COMMAND_PALETTE_EVENT = 'lilka:openCommandPalette';

export const parseConsoleNavFromParam = (value: string | null): ConsoleNavId | null => {
  return isConsoleNavId(value) ? value : null;
};

export const consoleSectionPath = (nav: ConsoleNavId, params?: { proposal?: string | null; trigger?: string | null }): string => {
  const search = new URLSearchParams({ nav });
  if (params?.proposal) search.set('proposal', params.proposal);
  if (params?.trigger) search.set('trigger', params.trigger);
  return `/console?${search.toString()}`;
};

const isConsoleNavId = (value: unknown): value is ConsoleNavId =>
  value === 'skills' ||
  value === 'mcp' ||
  value === 'triggers' ||
  value === 'commands' ||
  value === 'goals' ||
  value === 'browserSessions' ||
  value === 'memories' ||
  value === 'improvements' ||
  value === 'appearance' ||
  value === 'ai' ||
  value === 'analytics';

export const readStoredConsoleNav = (): ConsoleNavId => {
  try {
    const raw = localStorage.getItem(CONSOLE_NAV_STORAGE_KEY);
    if (raw === 'agencies' || raw === 'agents' || raw === 'remoteAccess' || raw === 'gitStatus' || raw === 'market') return DEFAULT_CONSOLE_NAV;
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
