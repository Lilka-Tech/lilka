import { useMemo } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import type { PromptFileCandidate } from '@/client/lilka/components/molecules/PromptAssist';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import { createGitIgnoredPathMatcher } from '@/client/lilka/features/workspace-files/gitIgnorePathMatcher';
import { trpc } from '@/client/lilka/service';
import type { AppearanceSpace, ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

const ROOT_PROMPT_FILE_CANDIDATES_STALE_TIME_MS = 30_000;
const ROOT_PROMPT_FILE_CANDIDATES_LIMIT = 100;

export interface PromptDirectoryEntry {
  name: string;
  isDirectory: boolean;
}

export function isHiddenPromptFileCandidateName(name: string): boolean {
  return name.startsWith('.');
}

export function isPromptFileCandidateVisible(entry: PromptDirectoryEntry, isGitIgnoredPath: (path: string) => boolean): boolean {
  return !entry.isDirectory && !isHiddenPromptFileCandidateName(entry.name) && !isGitIgnoredPath(entry.name);
}

export function createPromptFileCandidate(entry: PromptDirectoryEntry, icon: IconName, resolvedIcon: ResolvedIcon | undefined): PromptFileCandidate {
  return {
    path: entry.name,
    name: entry.name,
    isDirectory: entry.isDirectory,
    icon,
    resolvedIcon,
  };
}

export function useRootPromptFileCandidates(space: AppearanceSpace = 'code'): PromptFileCandidate[] {
  const rootFilesQuery = trpc.filesystemRouter.listDirectory.useQuery({ path: '.' }, { staleTime: ROOT_PROMPT_FILE_CANDIDATES_STALE_TIME_MS });
  const gitStatusQuery = trpc.gitRouter.status.useQuery({ cwd: '.' }, { retry: false, staleTime: ROOT_PROMPT_FILE_CANDIDATES_STALE_TIME_MS });
  const fileIconFor = useFileSystemIconResolver(space);

  const isGitIgnoredPath = useMemo(
    () => createGitIgnoredPathMatcher(gitStatusQuery.data?.root ?? '.', gitStatusQuery.data?.ignoredPaths ?? [], gitStatusQuery.data?.entries ?? []),
    [gitStatusQuery.data?.entries, gitStatusQuery.data?.ignoredPaths, gitStatusQuery.data?.root],
  );

  const visibleEntries = useMemo(
    () => (rootFilesQuery.data ?? []).filter((entry) => isPromptFileCandidateVisible(entry, isGitIgnoredPath)).slice(0, ROOT_PROMPT_FILE_CANDIDATES_LIMIT),
    [isGitIgnoredPath, rootFilesQuery.data],
  );

  const iconTargets = useMemo<FileSystemIconTarget[]>(
    () =>
      visibleEntries.map((entry) => ({
        key: entry.name,
        name: entry.name,
        isDirectory: entry.isDirectory,
        path: entry.name,
      })),
    [visibleEntries],
  );
  const resolvedIcons = useResolvedFileSystemIcons(space, iconTargets);

  return useMemo(
    () => visibleEntries.map((entry) => createPromptFileCandidate(entry, fileIconFor(entry.name, entry.isDirectory), resolvedIcons.get(entry.name))),
    [fileIconFor, resolvedIcons, visibleEntries],
  );
}
