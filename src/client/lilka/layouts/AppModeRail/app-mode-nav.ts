import type { IconName } from '@/client/lilka/components/atoms/Icon';
import type { AppMode } from '@/client/lilka/contexts/AppModeContext';

export interface AppModeNavItem {
  id: AppMode;
  label: string;
  icon: IconName;
  path: string;
}

/** Electron titlebar primary navigation (Console lives in the profile menu). */
export const APP_MODE_NAV_ITEMS: readonly AppModeNavItem[] = [
  { id: 'scout', label: 'Chat', icon: 'Chat', path: '/chat' },
  { id: 'forge', label: 'Código', icon: 'Code', path: '/code' },
  { id: 'projects', label: 'Projetos', icon: 'FolderOpen', path: '/projects' },
  { id: 'agents', label: 'Agentes', icon: 'Agents', path: '/agents' },
  { id: 'agencies', label: 'Agências', icon: 'Agency', path: '/agencies' },
  { id: 'cowork', label: 'Arquivos', icon: 'Cowork', path: '/cowork' },
  { id: 'browser', label: 'Navegador', icon: 'Web', path: '/browser' },
];

export const CONSOLE_NAV_ITEM: AppModeNavItem = {
  id: 'console',
  label: 'Console',
  icon: 'Box',
  path: '/console',
};

/** Shown on the right side of the Electron titlebar. */
export const ELECTRON_TITLEBAR_ACTION_ITEMS: readonly AppModeNavItem[] = [
  { id: 'inbox', label: 'Notificações', icon: 'Bell', path: '/inbox' },
  { id: 'marketplace', label: 'Marketplace', icon: 'Market', path: '/marketplace' },
];

/** Full list for the floating web dock. */
export const WEB_APP_MODE_NAV_ITEMS: readonly AppModeNavItem[] = [
  ...APP_MODE_NAV_ITEMS.slice(0, 5),
  CONSOLE_NAV_ITEM,
  { id: 'inbox', label: 'Inbox', icon: 'Bell', path: '/inbox' },
  { id: 'marketplace', label: 'Marketplace', icon: 'Market', path: '/marketplace' },
  ...APP_MODE_NAV_ITEMS.slice(5),
];

function allNavItems(): readonly AppModeNavItem[] {
  return [...APP_MODE_NAV_ITEMS, CONSOLE_NAV_ITEM, ...ELECTRON_TITLEBAR_ACTION_ITEMS];
}

export function appModePath(mode: AppMode): string {
  return allNavItems().find((item) => item.id === mode)?.path ?? '/chat';
}

export function appModeFromPathSegment(segment: string | undefined): AppMode | null {
  if (!segment) return null;
  if (segment === 'chat' || segment === 'scout' || segment === 'studio') return 'scout';
  if (segment === 'code' || segment === 'forge') return 'forge';
  if (segment === 'agents') return 'agents';
  if (segment === 'agencies') return 'agencies';
  if (segment === 'agent-stack' || segment === 'vault' || segment === 'console' || segment === 'logs') return 'console';
  if (segment === 'marketplace' || segment === 'market') return 'marketplace';
  if (segment === 'inbox') return 'inbox';
  const item = allNavItems().find((candidate) => candidate.id === segment);
  return item?.id ?? null;
}
