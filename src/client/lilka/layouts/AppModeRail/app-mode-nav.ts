import type { IconName } from '@/client/lilka/components/atoms/Icon';
import type { AppMode } from '@/client/lilka/contexts/AppModeContext';
import { personalSettingsPath, projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';

export interface AppModeNavItem {
  id: AppMode;
  label: string;
  icon: IconName;
  path: string;
}

/** All primary app surfaces — used by the command palette and path resolution. */
export const ALL_APP_MODE_NAV_ITEMS: readonly AppModeNavItem[] = [
  {
    id: 'projects',
    label: uiText('components.projects.2ae76d'),
    icon: 'FolderOpen',
    path: '/projects',
  },
  {
    id: 'usage',
    label: uiText('components.usage.and.costs.5fc88f'),
    icon: 'Activity',
    path: projectsHubPath('usage'),
  },
  {
    id: 'console',
    label: 'Console',
    icon: 'Box',
    path: projectsHubPath('console'),
  },
  {
    id: 'settings',
    label: uiText('chat.settings.cfe85a'),
    icon: 'Settings',
    path: personalSettingsPath(),
  },
  {
    id: 'inbox',
    label: 'Inbox',
    icon: 'Bell',
    path: projectsHubPath('notifications'),
  },
  {
    id: 'marketplace',
    label: 'Marketplace',
    icon: 'Market',
    path: projectsHubPath('marketplace'),
  },
];

/** Console and Marketplace — opened from the profile menu in the titlebar. */
export const PROFILE_MENU_SURFACE_ITEMS: readonly AppModeNavItem[] = [
  {
    id: 'console',
    label: 'Console',
    icon: 'Box',
    path: projectsHubPath('console'),
  },
  {
    id: 'marketplace',
    label: 'Marketplace',
    icon: 'Market',
    path: projectsHubPath('marketplace'),
  },
];

/** @deprecated Use PROFILE_MENU_SURFACE_ITEMS. Kept for keyboard shortcut indexing. */
export const ELECTRON_TITLEBAR_ACTION_ITEMS = PROFILE_MENU_SURFACE_ITEMS;

export function appModePath(mode: AppMode): string {
  if (mode === 'settings') return personalSettingsPath();
  if (mode === 'inbox') return projectsHubPath('notifications');
  return ALL_APP_MODE_NAV_ITEMS.find((item) => item.id === mode)?.path ?? '/projects';
}

export function appModeFromPathSegment(segment: string | undefined): AppMode | null {
  if (!segment) return null;
  // Legacy top-level routes now resolve to 'projects' since all work lives inside projects
  if (segment === 'chat' || segment === 'scout' || segment === 'studio') return 'projects';
  if (segment === 'code' || segment === 'forge') return 'projects';
  if (segment === 'cowork') return 'projects';
  if (segment === 'projects') return 'projects';
  // Workshop now lives inside projects — redirect to projects
  if (segment === 'workshop') return 'projects';
  if (segment === 'agents') return 'projects';
  if (segment === 'agencies') return 'projects';
  // Console & other surfaces
  if (segment === 'agent-stack' || segment === 'vault' || segment === 'console' || segment === 'logs') return 'console';
  if (segment === 'settings') return 'settings';
  if (segment === 'usage') return 'usage';
  if (segment === 'marketplace' || segment === 'market' || segment === 'cloud') return 'marketplace';
  if (segment === 'inbox') return 'inbox';
  if (segment === 'browser') return 'console';
  const item = ALL_APP_MODE_NAV_ITEMS.find((candidate) => candidate.id === segment);
  return item?.id ?? null;
}
