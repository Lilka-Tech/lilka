import type { IconName } from '@/client/lilka/components/atoms/Icon';
import type { AppMode } from '@/client/lilka/contexts/AppModeContext';

export interface AppModeNavItem {
  id: AppMode;
  label: string;
  icon: IconName;
  path: string;
}

/** Electron titlebar primary navigation — Projects only (Workshop moved to actions). */
export const APP_MODE_NAV_ITEMS: readonly AppModeNavItem[] = [{ id: 'projects', label: 'Projetos', icon: 'FolderOpen', path: '/projects' }];

export const CONSOLE_NAV_ITEM: AppModeNavItem = {
  id: 'console',
  label: 'Console',
  icon: 'Box',
  path: '/console',
};

/** Shown on the right side of the Electron titlebar — Workshop + Marketplace. */
export const ELECTRON_TITLEBAR_ACTION_ITEMS: readonly AppModeNavItem[] = [
  { id: 'workshop', label: 'Workshop', icon: 'Tool', path: '/workshop' },
  { id: 'marketplace', label: 'Marketplace', icon: 'Market', path: '/marketplace' },
];

/** Full list for the floating web dock. */
export const WEB_APP_MODE_NAV_ITEMS: readonly AppModeNavItem[] = [
  { id: 'projects', label: 'Projetos', icon: 'FolderOpen', path: '/projects' },
  { id: 'workshop', label: 'Workshop', icon: 'Tool', path: '/workshop' },
  CONSOLE_NAV_ITEM,
  { id: 'inbox', label: 'Inbox', icon: 'Bell', path: '/inbox' },
  { id: 'marketplace', label: 'Marketplace', icon: 'Market', path: '/marketplace' },
];

function allNavItems(): readonly AppModeNavItem[] {
  return [...APP_MODE_NAV_ITEMS, { id: 'workshop', label: 'Workshop', icon: 'Tool', path: '/workshop' }, CONSOLE_NAV_ITEM, ...ELECTRON_TITLEBAR_ACTION_ITEMS];
}

export function appModePath(mode: AppMode): string {
  return allNavItems().find((item) => item.id === mode)?.path ?? '/projects';
}

export function appModeFromPathSegment(segment: string | undefined): AppMode | null {
  if (!segment) return null;
  // Legacy top-level routes now resolve to 'projects' since all work lives inside projects
  if (segment === 'chat' || segment === 'scout' || segment === 'studio') return 'projects';
  if (segment === 'code' || segment === 'forge') return 'projects';
  if (segment === 'cowork') return 'projects';
  if (segment === 'projects') return 'projects';
  // Workshop (agents + agencies unified)
  if (segment === 'workshop') return 'workshop';
  if (segment === 'agents') return 'workshop';
  if (segment === 'agencies') return 'workshop';
  // Console & other surfaces
  if (segment === 'agent-stack' || segment === 'vault' || segment === 'console' || segment === 'logs') return 'console';
  if (segment === 'marketplace' || segment === 'market') return 'marketplace';
  if (segment === 'inbox') return 'inbox';
  if (segment === 'browser') return 'console';
  const item = allNavItems().find((candidate) => candidate.id === segment);
  return item?.id ?? null;
}
