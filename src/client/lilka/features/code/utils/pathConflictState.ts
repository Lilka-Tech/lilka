import type { ProjectFileConflict, ProjectFileOverlayEntry } from '@/client/lilka/features/code/utils/projectFileOverlay';

export type ConflictEditTargetKind = 'repository' | 'workspace';

export type ConflictEditTarget = {
  id: string;
  kind: ConflictEditTargetKind;
  label: string;
  absolutePath: string;
  scopeId?: string;
  overlayEntry?: ProjectFileOverlayEntry;
};

export type PathConflictViewMode = 'split' | 'merged';

function joinPath(root: string, ...segments: string[]): string {
  const normalizedRoot = root.replace(/\/+$/, '');
  const tail = segments
    .filter(Boolean)
    .map((segment) => segment.replace(/^\/+|\/+$/g, ''))
    .join('/');
  return tail ? `${normalizedRoot}/${tail}` : normalizedRoot;
}

function uniqueNonEmptyContents(contents: string[]): string[] {
  return [...new Set(contents.filter((content) => content.length > 0))];
}

/** True when more than one distinct non-empty body exists across the compared targets. */
export function versionsStillConflict(contents: string[]): boolean {
  return uniqueNonEmptyContents(contents).length > 1;
}

export function buildSingleScopeEditTarget(
  entry: ProjectFileOverlayEntry,
  scopeLabelById: Map<string, string> = new Map(),
): ConflictEditTarget {
  return {
    id: entry.scopeId,
    kind: 'workspace',
    label: scopeLabelById.get(entry.scopeId) ?? entry.scopeLabel,
    absolutePath: entry.worktreeAbsolutePath,
    scopeId: entry.scopeId,
    overlayEntry: entry,
  };
}

export function buildSingleScopeCompareTargets(
  entry: ProjectFileOverlayEntry,
  projectRoot: string,
  includeRepository: boolean,
  scopeLabelById: Map<string, string> = new Map(),
  repositoryAbsolutePath?: string,
): ConflictEditTarget[] {
  const workspace = buildSingleScopeEditTarget(entry, scopeLabelById);
  if (!includeRepository || !projectRoot) return [workspace];
  return [buildRepositoryEditTarget(projectRoot, entry.normalizedPath, repositoryAbsolutePath), workspace];
}

export function resolvePathConflictViewMode(input: {
  repositoryContent: string | null;
  workspaceContents: string[];
}): PathConflictViewMode {
  const workspaceUnique = uniqueNonEmptyContents(input.workspaceContents);
  if (workspaceUnique.length > 1) return 'split';
  if (input.repositoryContent == null) return 'split';
  if (workspaceUnique.length === 0) return 'merged';
  const workspaceContent = input.workspaceContents.find((content) => content.length > 0) ?? '';
  return workspaceContent === input.repositoryContent ? 'merged' : 'split';
}

export function buildRepositoryEditTarget(projectRoot: string, normalizedPath: string, absolutePath?: string): ConflictEditTarget {
  return {
    id: '__repository__',
    kind: 'repository',
    label: 'Repositório original (integrado)',
    absolutePath: absolutePath ?? joinPath(projectRoot, normalizedPath),
  };
}

export function buildConflictEditTargets(
  conflict: ProjectFileConflict,
  projectRoot: string,
  includeRepository: boolean,
  scopeLabelById: Map<string, string> = new Map(),
  repositoryAbsolutePath?: string,
): ConflictEditTarget[] {
  const targets: ConflictEditTarget[] = [];
  if (includeRepository) {
    targets.push(buildRepositoryEditTarget(projectRoot, conflict.normalizedPath, repositoryAbsolutePath));
  }
  const seenScopes = new Set<string>();
  for (const entry of conflict.entries) {
    if (seenScopes.has(entry.scopeId)) continue;
    seenScopes.add(entry.scopeId);
    targets.push({
      id: entry.scopeId,
      kind: 'workspace',
      label: scopeLabelById.get(entry.scopeId) ?? formatScopeOriginLabelFromEntry(entry),
      absolutePath: entry.worktreeAbsolutePath,
      scopeId: entry.scopeId,
      overlayEntry: entry,
    });
  }
  return targets;
}

function formatScopeOriginLabelFromEntry(entry: ProjectFileOverlayEntry): string {
  if (entry.ownerKind === 'agency_task') return `Task · ${entry.scopeId.slice(0, 8)}`;
  return `Chat · ${entry.scopeId.slice(0, 8)}`;
}

export function syntheticAddedFileChange(normalizedPath: string, content: string) {
  const lines = content.split('\n');
  return {
    path: normalizedPath,
    workspaceRelativePath: normalizedPath,
    status: 'added' as const,
    hunks: [
      {
        oldStart: 0,
        oldCount: 0,
        newStart: 1,
        newCount: lines.length,
        lines: lines.map((line, index) => ({
          type: '+' as const,
          content: line,
          newLineNumber: index + 1,
        })),
      },
    ],
  };
}
