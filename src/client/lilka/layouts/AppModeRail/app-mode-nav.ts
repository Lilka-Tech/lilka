import type { IconName } from '@/client/lilka/components/atoms/Icon';
import type { AppMode } from '@/client/lilka/contexts/AppModeContext';

export interface AppModeNavItem {
  id: AppMode;
  label: string;
  icon: IconName;
  path: string;
}

/** All primary app surfaces — used by the command palette and path resolution. */
export const ALL_APP_MODE_NAV_ITEMS: readonly AppModeNavItem[] = [
  { id: 'projects', label: 'Projetos', icon: 'FolderOpen', path: '/projects' },
  { id: 'workshop', label: 'Workshop', icon: 'Tool', path: '/workshop' },
  { id: 'console', label: 'Console', icon: 'Box', path: '/console' },
  { id: 'inbox', label: 'Inbox', icon: 'Bell', path: '/inbox' },
  { id: 'marketplace', label: 'Marketplace', icon: 'Market', path: '/marketplace' },
];

/** Shown on the right side of the unified top bar — Workshop, Console and Marketplace. */
export const ELECTRON_TITLEBAR_ACTION_ITEMS: readonly AppModeNavItem[] = [
  { id: 'workshop', label: 'Workshop', icon: 'Tool', path: '/workshop' },
  { id: 'console', label: 'Console', icon: 'Box', path: '/console' },
  { id: 'marketplace', label: 'Marketplace', icon: 'Market', path: '/marketplace' },
];

export function appModePath(mode: AppMode): string {
  return ALL_APP_MODE_NAV_ITEMS.find((item) => item.id === mode)?.path ?? '/projects';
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
  const item = ALL_APP_MODE_NAV_ITEMS.find((candidate) => candidate.id === segment);
  return item?.id ?? null;
}
