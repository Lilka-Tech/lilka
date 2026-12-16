import type { ProjectWorkspaceTab } from '@/client/lilka/lib/routes';
import { normalizeProjectWorkspaceTab, projectWorkspacePath } from '@/client/lilka/lib/routes';

export type { ProjectWorkspaceTab } from '@/client/lilka/lib/routes';
export { projectWorkspacePath } from '@/client/lilka/lib/routes';

const LAST_TAB_PREFIX = 'lilka:project:';
const LAST_TAB_SUFFIX = ':lastTab';
const LAST_ACTIVE_PROJECT_KEY = 'lilka:lastActiveProjectId';

const VALID_TABS = new Set<ProjectWorkspaceTab>(['work', 'harness']);

function migrateStoredTab(stored: string | null): ProjectWorkspaceTab {
  if (stored === 'chat' || stored === 'agencies' || stored === 'broker' || stored === 'code' || stored === 'cowork') return 'work';
  if (stored === 'workshop') return 'harness';
  if (stored === 'settings' || stored === 'browser' || stored === 'memories' || stored === 'providers' || stored === 'recordings') return 'harness';
  if (stored && VALID_TABS.has(stored as ProjectWorkspaceTab)) return stored as ProjectWorkspaceTab;
  return 'work';
}

export function readProjectLastTab(projectId: string): ProjectWorkspaceTab {
  try {
    return migrateStoredTab(localStorage.getItem(`${LAST_TAB_PREFIX}${projectId}${LAST_TAB_SUFFIX}`));
  } catch {
    return 'work';
  }
}

export function writeProjectLastTab(projectId: string, tab: ProjectWorkspaceTab): void {
  try {
    localStorage.setItem(`${LAST_TAB_PREFIX}${projectId}${LAST_TAB_SUFFIX}`, tab);
  } catch {
    /* ignore */
  }
}

export function projectLinesPath(projectId: string, lineId?: string | null): string {
  const base = `${projectWorkspacePath(projectId, 'work')}?view=agencies`;
  if (!lineId) return base;
  return `${base}&agency=${lineId}`;
}

export function projectWorkConversationPath(projectId: string, conversationId?: string | null): string {
  const base = projectWorkspacePath(projectId, 'work');
  if (!conversationId) return base;
  return `${base}?conversation=${encodeURIComponent(conversationId)}`;
}

/** @deprecated Use projectWorkConversationPath */
export const projectBrokerConversationPath = projectWorkConversationPath;

export function projectLineTaskPath(projectId: string, lineId: string, taskId: string): string {
  return `${projectLinesPath(projectId, lineId)}&task=${encodeURIComponent(taskId)}`;
}

export function projectHarnessResourcePath(projectId: string, resourceType = 'agents', resourceId?: string, section?: string): string {
  let path = `/projects/${projectId}/harness/resources/${resourceType}`;
  if (resourceId) path += `/${encodeURIComponent(resourceId)}`;
  if (resourceId && section) path += `/${section}`;
  return path;
}

/** @deprecated Use projectHarnessResourcePath. Workshop routes now live inside Harness Resources. */
export function projectHarnessWorkshopPath(projectId: string, resourceType?: string, resourceId?: string, section?: string): string {
  return projectHarnessResourcePath(projectId, resourceType ?? 'agents', resourceId, section);
}

export function projectHarnessPath(projectId: string, options?: { section?: string; proposal?: string | null; trigger?: string | null }): string {
  const search = new URLSearchParams();
  if (options?.proposal) search.set('proposal', options.proposal);
  if (options?.trigger) search.set('trigger', options.trigger);
  const query = search.toString();

  let sectionPath = 'resources/agents';
  if (options?.section) {
    const sectionMap: Record<string, string> = {
      'harness-overview': 'resources/agents',
      'harness-sharing-boundary': 'resources/general',
      'harness-agents': 'resources/agents',
      'harness-lines': 'resources/lines',
      'harness-tasks': 'resources/tasks',
      'harness-conversations': 'resources/conversations',
      'harness-commands': 'resources/commands',
      'harness-memories': 'resources/memories',
      'harness-browser': 'resources/browser',
      'harness-triggers': 'resources/triggers',
      'harness-improvements': 'resources/improvements',
      'harness-settings': 'resources/general',
      'harness-team': 'resources/general',
    };
    sectionPath = sectionMap[options.section] ?? options.section;
  }

  return `/projects/${projectId}/harness/${sectionPath}${query ? `?${query}` : ''}`;
}

/** @deprecated Use route-based navigation via projectHarnessPath instead. */
export function scrollToHarnessSection(sectionId: string): void {
  document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

export function clearLastActiveProjectId(expectedProjectId?: string): void {
  try {
    if (expectedProjectId && localStorage.getItem(LAST_ACTIVE_PROJECT_KEY) !== expectedProjectId) return;
    localStorage.removeItem(LAST_ACTIVE_PROJECT_KEY);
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

export { normalizeProjectWorkspaceTab };
