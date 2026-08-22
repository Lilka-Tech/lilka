import { useMemo } from 'react';
import { toRelativePath } from '@/client/lilka/features/code/hooks/useGitStatusDecorations';
import type { ProjectFileOverlayEntry } from '@/client/lilka/features/code/utils/projectFileOverlay';
import type { FileChangeEntry, FileChangeStatus } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

export interface AgentChangeDecoration {
  status: FileChangeStatus;
  /** True when the change exists only in the agent workspace (not yet in the project folder). */
  worktreeOnly: boolean;
  changePath: string;
  scopeId?: string;
  scopeLabel?: string;
  conflict?: boolean;
}

function normalizeRelativePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

function relativeKeysForChange(change: FileChangeEntry): string[] {
  const keys = [change.workspaceRelativePath, change.repositoryRelativePath, change.path, change.oldPath]
    .filter((value): value is string => Boolean(value?.trim()))
    .map(normalizeRelativePath);
  return [...new Set(keys)];
}

function statusPriority(status: FileChangeStatus): number {
  switch (status) {
    case 'deleted':
      return 4;
    case 'renamed':
      return 3;
    case 'added':
      return 2;
    case 'modified':
      return 1;
    default:
      return 0;
  }
}

export function useAgentChangeDecorations(
  changes: FileChangeEntry[],
  projectRoot: string,
  knownAbsolutePaths?: Set<string>,
  overlayEntries: ProjectFileOverlayEntry[] = [],
  conflictPaths: Set<string> = new Set(),
) {
  return useMemo(() => {
    const byRelativePath = new Map<string, AgentChangeDecoration>();

    for (const entry of overlayEntries) {
      const decoration: AgentChangeDecoration = {
        status: entry.status,
        worktreeOnly: knownAbsolutePaths ? !knownAbsolutePaths.has(entry.displayAbsolutePath) : true,
        changePath: entry.normalizedPath,
        scopeId: entry.scopeId,
        scopeLabel: entry.scopeLabel,
        conflict: conflictPaths.has(entry.normalizedPath),
      };
      const existing = byRelativePath.get(entry.normalizedPath);
      if (!existing || statusPriority(entry.status) >= statusPriority(existing.status)) {
        byRelativePath.set(entry.normalizedPath, decoration);
      }
    }

    for (const change of changes) {
      const keys = relativeKeysForChange(change);
      const primaryKey = keys[0] ?? normalizeRelativePath(change.path);
      const absoluteCandidates = keys.map((key) => (projectRoot ? `${projectRoot.replace(/\/+$/, '')}/${key}` : key));
      const existsInProjectTree = knownAbsolutePaths
        ? absoluteCandidates.some((candidate) => knownAbsolutePaths.has(candidate))
        : false;
      const decoration: AgentChangeDecoration = {
        status: change.status,
        worktreeOnly: knownAbsolutePaths ? !existsInProjectTree : false,
        changePath: change.path,
        conflict: conflictPaths.has(primaryKey),
      };

      for (const key of keys) {
        const existing = byRelativePath.get(key);
        if (!existing || statusPriority(change.status) >= statusPriority(existing.status)) {
          byRelativePath.set(key, decoration);
        }
      }
    }

    const decorationForAbsolutePath = (absolutePath: string): AgentChangeDecoration | null => {
      if (!projectRoot) return null;
      const relative = normalizeRelativePath(toRelativePath(projectRoot, absolutePath));
      if (!relative) return null;
      return byRelativePath.get(relative) ?? null;
    };

    return { byRelativePath, decorationForAbsolutePath };
  }, [changes, conflictPaths, knownAbsolutePaths, overlayEntries, projectRoot]);
}

export const AGENT_CHANGE_STATUS_META: Record<FileChangeStatus, { label: string; title: string; color: string }> = {
  added: { label: 'A', title: 'Adicionado pelo agente', color: 'var(--lk-info)' },
  modified: { label: 'M', title: 'Modificado pelo agente', color: 'var(--lk-run)' },
  deleted: { label: 'D', title: 'Removido pelo agente', color: 'var(--lk-err)' },
  renamed: { label: 'R', title: 'Renomeado pelo agente', color: 'var(--lk-accent)' },
};
