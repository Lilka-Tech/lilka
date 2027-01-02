import type { ProjectActivityEntry } from '@/client/lilka/features/inbox/useProjectActivity';
import { t as uiText } from '@/client/lilka/i18n';
import type { ProjectListItemResponse } from '@/server/lilka/projects/inbound/dtos/project.dto';

export interface ProjectScopePresentation {
  label: string;
  title: string;
  shortPath: string | null;
  hasDotAgents: boolean;
  subprojects: string[];
}

export interface ProjectCardViewModel {
  project: ProjectListItemResponse;
  name: string;
  scope: ProjectScopePresentation;
  activityLine: string;
  lastActivityMs: number;
  linesCount: number;
  tasksCount: number;
  runningCount: number;
  unreadCount: number;
  isRunning: boolean;
  isActive: boolean;
  isPinned: boolean;
}

export interface GroupedProjects {
  pinned: ProjectCardViewModel[];
  active: ProjectCardViewModel[];
  other: ProjectCardViewModel[];
  total: number;
}

const HOME_DIR_RE = /^(?:\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=$|[\\/])/;

/** Shortens an absolute filesystem path for compact display while preserving the tail segments. */
export function shortenProjectPath(rawPath: string | null | undefined, maxSegments = 3): string | null {
  if (!rawPath) return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  const normalized = trimmed.replace(/\\/g, '/').replace(/\/+$/, '');
  if (!normalized) return '/';

  const isHomeRelative = HOME_DIR_RE.test(trimmed);
  const replaced = isHomeRelative ? normalized.replace(/^\/(?:Users|home)\/[^/]+|^[A-Za-z]:\/Users\/[^/]+/, '~') : normalized;

  if (replaced === '~') return '~';
  if (replaced === '~/.agents') return '~/.agents/';

  const parts = replaced.split('/').filter(Boolean);
  if (isHomeRelative) {
    // parts[0] === '~'
    const tail = parts.slice(1);
    if (tail.length === 0) return '~';
    if (tail.length <= maxSegments) {
      const joined = `~/${tail.join('/')}`;
      return tail[tail.length - 1] === '.agents' ? `${joined}/` : joined;
    }
    const kept = tail.slice(-Math.max(1, maxSegments - 1));
    const joined = `~/…/${kept.join('/')}`;
    return kept[kept.length - 1] === '.agents' ? `${joined}/` : joined;
  }

  const leadingSlash = replaced.startsWith('/') ? '/' : '';
  if (parts.length <= maxSegments) {
    const joined = `${leadingSlash}${parts.join('/')}`;
    return parts[parts.length - 1] === '.agents' ? `${joined}/` : joined;
  }
  const kept = parts.slice(-Math.max(1, maxSegments - 1));
  const joined = `${leadingSlash}…/${kept.join('/')}`;
  return kept[kept.length - 1] === '.agents' ? `${joined}/` : joined;
}

export function formatRelativeLastActivity(isoOrMs: string | number | null | undefined, nowMs = Date.now()): string {
  const timestampMs = typeof isoOrMs === 'number' ? isoOrMs : typeof isoOrMs === 'string' ? Date.parse(isoOrMs) : Number.NaN;
  if (!Number.isFinite(timestampMs)) return uiText('usage.age.never');
  const diffMin = Math.max(0, Math.floor((nowMs - timestampMs) / 60_000));
  if (diffMin < 1) return uiText('usage.age.justNow');
  if (diffMin < 60) return uiText('usage.age.minutes', { count: diffMin });
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 48) return uiText('usage.age.hours', { count: diffHr });
  return uiText('usage.age.days', { count: Math.floor(diffHr / 24) });
}

export function formatProjectScope(project: ProjectListItemResponse, catalogSubprojects?: string[]): ProjectScopePresentation {
  const subprojects = [...new Set([...(project.subprojectPaths ?? []), ...(catalogSubprojects ?? [])].map((entry) => entry.trim()).filter(Boolean))];
  const shortFolder = shortenProjectPath(project.localFolderPath);
  const shortHarnessRepo = shortenProjectPath(project.harnessRepositoryPath);
  const hasDedicatedHarness = Boolean(project.harnessRepositoryPath?.trim());
  const hasEmbeddedHarness = Boolean(project.harnessSharingEnabled || project.harnessAdoptionStatus === 'adopted');
  const hasPendingHarness = project.harnessAdoptionStatus === 'pending_review';
  const hasDotAgents = hasDedicatedHarness || hasEmbeddedHarness;

  const segments: string[] = [];
  if (shortFolder) {
    segments.push(shortFolder);
  } else if (shortHarnessRepo) {
    segments.push(shortHarnessRepo);
  } else {
    segments.push(uiText('projects.hub.scope.localWorkspace'));
  }

  if (shortFolder && shortHarnessRepo && shortHarnessRepo !== shortFolder) {
    segments.push(shortHarnessRepo);
  } else if (shortFolder && hasEmbeddedHarness) {
    segments.push('.agents/');
  } else if (shortFolder && hasPendingHarness) {
    segments.push(uiText('projects.hub.scope.dotAgentsPending'));
  }

  if (subprojects.length > 0) {
    segments.push(uiText('projects.hub.scope.subprojects', { count: subprojects.length }));
  }

  const titleParts: string[] = [];
  if (project.localFolderPath) titleParts.push(project.localFolderPath);
  if (project.harnessRepositoryPath && project.harnessRepositoryPath !== project.localFolderPath) {
    titleParts.push(`Harness: ${project.harnessRepositoryPath}`);
  } else if (hasEmbeddedHarness && project.localFolderPath) {
    titleParts.push('.agents/');
  }
  if (subprojects.length > 0) {
    titleParts.push(subprojects.join(', '));
  }

  return {
    label: segments.join(' · '),
    title: titleParts.join(' · ') || segments.join(' · '),
    shortPath: shortFolder ?? shortHarnessRepo,
    hasDotAgents,
    subprojects,
  };
}

export function formatProjectActivityLine(lastActivityIso: string | null | undefined, linesCount: number, tasksCount: number, nowMs = Date.now()): string {
  const lastActivity = formatRelativeLastActivity(lastActivityIso, nowMs);
  if (linesCount === 0 && tasksCount === 0) {
    return `${lastActivity} · ${uiText('projects.hub.activity.harnessReady')}`;
  }
  const linesLabel = uiText('projects.hub.activity.lines', { count: linesCount });
  const tasksLabel = uiText('projects.hub.activity.tasks', { count: tasksCount });
  return `${lastActivity} · ${linesLabel} · ${tasksLabel}`;
}

function compareViewModels(a: ProjectCardViewModel, b: ProjectCardViewModel): number {
  const aLiveRank = a.isRunning ? 2 : a.unreadCount > 0 ? 1 : 0;
  const bLiveRank = b.isRunning ? 2 : b.unreadCount > 0 ? 1 : 0;
  if (aLiveRank !== bLiveRank) return bLiveRank - aLiveRank;
  if (a.lastActivityMs !== b.lastActivityMs) return b.lastActivityMs - a.lastActivityMs;
  return a.name.localeCompare(b.name);
}

export function buildGroupedProjects({
  projects,
  activityByProjectId,
  pinnedIds,
  query,
  catalogSubprojectsByProjectId,
  nowMs = Date.now(),
}: {
  projects: ProjectListItemResponse[];
  activityByProjectId: Map<string, ProjectActivityEntry>;
  pinnedIds: ReadonlySet<string>;
  query: string;
  catalogSubprojectsByProjectId?: Map<string, string[]>;
  nowMs?: number;
}): GroupedProjects {
  const normalizedQuery = query.trim().toLowerCase();
  const pinned: ProjectCardViewModel[] = [];
  const active: ProjectCardViewModel[] = [];
  const other: ProjectCardViewModel[] = [];

  for (const project of projects) {
    const catalogSubprojects = catalogSubprojectsByProjectId?.get(project.id);
    const scope = formatProjectScope(project, catalogSubprojects);
    const name = project.name || uiText('components.unnamed.54e5aa');

    if (normalizedQuery) {
      const searchable = [name, project.description, project.localFolderPath, project.harnessRepositoryPath, ...scope.subprojects]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(normalizedQuery)) continue;
    }

    const activity = activityByProjectId.get(project.id);
    const runningCount = activity?.runningCount ?? 0;
    const unreadCount = activity?.unreadCount ?? 0;
    const isRunning = runningCount > 0;
    const isActive = isRunning || unreadCount > 0;
    const isPinned = pinnedIds.has(project.id);
    const linesCount = project.linesCount ?? project.linkedAgencyIds?.length ?? 0;
    const tasksCount = project.tasksCount ?? 0;
    const lastActivityIso = project.lastActivityAt ?? project.updatedAt;
    const parsedMs = Date.parse(lastActivityIso);
    const lastActivityMs = Number.isFinite(parsedMs) ? parsedMs : 0;

    const item: ProjectCardViewModel = {
      project,
      name,
      scope,
      activityLine: formatProjectActivityLine(lastActivityIso, linesCount, tasksCount, nowMs),
      lastActivityMs,
      linesCount,
      tasksCount,
      runningCount,
      unreadCount,
      isRunning,
      isActive,
      isPinned,
    };

    if (isPinned) pinned.push(item);
    else if (isActive) active.push(item);
    else other.push(item);
  }

  pinned.sort(compareViewModels);
  active.sort(compareViewModels);
  other.sort(compareViewModels);

  return {
    pinned,
    active,
    other,
    total: pinned.length + active.length + other.length,
  };
}
