import type { ProjectWorkspaceTab } from './types';

const LAST_TAB_PREFIX = 'lilka:project:';
const LAST_TAB_SUFFIX = ':lastTab';
const LAST_ACTIVE_PROJECT_KEY = 'lilka:lastActiveProjectId';

const VALID_TABS = new Set<ProjectWorkspaceTab>(['chat', 'code', 'settings', 'harness']);

export function readProjectLastTab(projectId: string): ProjectWorkspaceTab {
  try {
    const stored = localStorage.getItem(`${LAST_TAB_PREFIX}${projectId}${LAST_TAB_SUFFIX}`);
    if (stored === 'cowork' || stored === 'browser' || stored === 'memories' || stored === 'providers' || stored === 'recordings') return 'code';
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

export function projectHarnessPath(projectId: string, options?: { section?: string; proposal?: string | null; trigger?: string | null }): string {
  const search = new URLSearchParams();
  if (options?.proposal) search.set('proposal', options.proposal);
  if (options?.trigger) search.set('trigger', options.trigger);
  const query = search.toString();
  const hash = options?.section ? `#${options.section}` : '';
  return `/projects/${projectId}/harness${query ? `?${query}` : ''}${hash}`;
}

export function scrollToHarnessSection(sectionId: string): void {
  document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export function projectSettingsPath(projectId: string): string {
  return `/projects/${projectId}/settings`;
}

export function readLastActiveProjectId(): string | null {
  try {
    const stored = localStorage.getItem(LAST_ACTIVE_PROJECT_KEY);
    return stored?.trim() ? stored : null;
  } catch {
    return null;
  }
}

export function writeLastActiveProjectId(projectId: string): void {
  try {
    localStorage.setItem(LAST_ACTIVE_PROJECT_KEY, projectId);
  } catch {
    /* ignore */
  }
}

export function projectIdFromPath(pathname: string): string | null {
  const parts = pathname.split('/').filter(Boolean);
  return parts[0] === 'projects' && parts[1] ? parts[1] : null;
}

/** Resolves where the global "Projetos" nav should land without competing with the in-workspace switcher. */
export function resolveProjectsNavTarget(pathname: string): string {
  const activeProjectId = projectIdFromPath(pathname);
  if (activeProjectId) return pathname;
  if (pathname === '/projects' || pathname.startsWith('/projects?')) return '/projects';

  const lastId = readLastActiveProjectId();
  if (lastId) return projectWorkspacePath(lastId, readProjectLastTab(lastId));
  return '/projects';
}
