import type { ProjectWorkspaceTab } from './types';

const LAST_TAB_PREFIX = 'lilka:project:';
const LAST_TAB_SUFFIX = ':lastTab';

const VALID_TABS = new Set<ProjectWorkspaceTab>(['chat', 'code', 'cowork', 'harness', 'memories', 'providers', 'recordings', 'settings']);

export function readProjectLastTab(projectId: string): ProjectWorkspaceTab {
  try {
    const stored = localStorage.getItem(`${LAST_TAB_PREFIX}${projectId}${LAST_TAB_SUFFIX}`);
    if (stored === 'browser') return 'providers';
    if (stored && VALID_TABS.has(stored as ProjectWorkspaceTab)) return stored as ProjectWorkspaceTab;
  } catch {
    /* ignore */
  }
  return 'chat';
}

export function writeProjectLastTab(projectId: string, tab: ProjectWorkspaceTab): void {
  try {
    localStorage.setItem(`${LAST_TAB_PREFIX}${projectId}${LAST_TAB_SUFFIX}`, tab);
  } catch {
    /* ignore */
  }
}

export function projectWorkspacePath(projectId: string, tab: ProjectWorkspaceTab): string {
  return `/projects/${projectId}/${tab}`;
}

export function projectProvidersPath(projectId: string): string {
  return `/projects/${projectId}/providers`;
}

export function projectSettingsPath(projectId: string): string {
  return `/projects/${projectId}/settings`;
}
