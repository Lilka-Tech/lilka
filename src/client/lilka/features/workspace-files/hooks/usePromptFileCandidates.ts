import { useMemo } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import type { PromptFileCandidate } from '@/client/lilka/components/molecules/PromptAssist';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import { createGitIgnoredPathMatcher, type GitIgnoreStatusEntry } from '@/client/lilka/features/workspace-files/gitIgnorePathMatcher';
import { trpc } from '@/client/lilka/service';
import type { AppearanceSpace, ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

const ROOT_PROMPT_FILE_CANDIDATES_STALE_TIME_MS = 30_000;
const ROOT_PROMPT_FILE_CANDIDATES_LIMIT = 100;
const ROOT_PROMPT_FILE_CANDIDATES_EMPTY_MESSAGE = 'Nenhum arquivo raiz disponível para anexar ao prompt.';
const ROOT_PROMPT_FILE_CANDIDATES_ERROR_MESSAGE = 'Não foi possível carregar arquivos do workspace para o PromptAssist.';
const ROOT_PROMPT_FILE_CANDIDATES_LOADING_MESSAGE = 'Carregando arquivos do workspace para o PromptAssist.';
const ROOT_PROMPT_FILE_CANDIDATES_RECOVERY_LABEL = 'Tente recarregar os arquivos do workspace.';

export interface RootPromptFileCandidatesOptions {
  includeGitIgnoredFilter?: boolean;
  projectRoot?: string;
  projectRootRequired?: boolean;
}

export interface RootPromptFileCandidatesState {
  candidates: PromptFileCandidate[];
  isLoading: boolean;
  isError: boolean;
  errorMessage: string | null;
  emptyMessage: string | null;
  loadingMessage: string | null;
  recoveryLabel: string | null;
}

export interface PromptDirectoryEntry {
  name: string;
  isDirectory: boolean;
}

export function isHiddenPromptFileCandidateName(name: string): boolean {
  return name.startsWith('.');
}

function normalizePromptFileCandidateName(name: string): string {
  return name.trim();
}

function isValidPromptFileCandidateName(name: string): boolean {
  return normalizePromptFileCandidateName(name).length > 0;
}

export function isPromptFileCandidateVisible(entry: PromptDirectoryEntry, isGitIgnoredPath: (path: string) => boolean): boolean {
  const name = normalizePromptFileCandidateName(entry.name);
  return !entry.isDirectory && isValidPromptFileCandidateName(name) && !isHiddenPromptFileCandidateName(name) && !isGitIgnoredPath(name);
}

export function createPromptFileCandidate(entry: PromptDirectoryEntry, icon: IconName, resolvedIcon: ResolvedIcon | undefined): PromptFileCandidate {
  const name = normalizePromptFileCandidateName(entry.name);
  return {
    path: name,
    name,
    isDirectory: entry.isDirectory,
    icon,
    resolvedIcon,
  };
}

function comparePromptDirectoryEntries(a: PromptDirectoryEntry, b: PromptDirectoryEntry): number {
  return normalizePromptFileCandidateName(a.name).localeCompare(normalizePromptFileCandidateName(b.name), 'pt-BR', { sensitivity: 'base' });
}

export function useRootPromptFileCandidatesState(
  space: AppearanceSpace = 'code',
  options: RootPromptFileCandidatesOptions = {},
): RootPromptFileCandidatesState {
  const includeGitIgnoredFilter = options.includeGitIgnoredFilter ?? true;
  const projectRootRequired = options.projectRootRequired ?? false;
  const projectRoot = options.projectRoot;
  const rootFilesQuery = trpc.filesystemRouter.listDirectory.useQuery(
    { path: projectRoot || '.', projectRoot: projectRoot || undefined },
    { staleTime: ROOT_PROMPT_FILE_CANDIDATES_STALE_TIME_MS, enabled: !projectRootRequired || !!projectRoot },
  );
  const gitStatusQuery = trpc.gitStatusRouter.queryGitStatus.useQuery(
    { cwd: projectRoot || '.' },
    { enabled: includeGitIgnoredFilter && (!projectRootRequired || !!projectRoot), retry: false, staleTime: ROOT_PROMPT_FILE_CANDIDATES_STALE_TIME_MS },
  );
  const fileIconFor = useFileSystemIconResolver(space);

  const isGitIgnoredPath = useMemo(() => {
    if (!includeGitIgnoredFilter) return () => false;
    const status = gitStatusQuery.data as { root?: string; ignoredPaths?: string[]; entries?: GitIgnoreStatusEntry[] } | undefined;
    return createGitIgnoredPathMatcher(status?.root ?? projectRoot ?? '.', status?.ignoredPaths ?? [], status?.entries ?? []);
  }, [gitStatusQuery.data, includeGitIgnoredFilter, projectRoot]);

  const visibleEntries = useMemo(
    () =>
      ((rootFilesQuery.data ?? []) as unknown as PromptDirectoryEntry[])
        .filter((entry) => isPromptFileCandidateVisible(entry, isGitIgnoredPath))
        .sort(comparePromptDirectoryEntries)
        .slice(0, ROOT_PROMPT_FILE_CANDIDATES_LIMIT),
    [isGitIgnoredPath, rootFilesQuery.data],
  );

  const iconTargets = useMemo<FileSystemIconTarget[]>(
    () =>
      visibleEntries.map((entry) => {
        const name = normalizePromptFileCandidateName(entry.name);
        return {
          key: name,
          name,
          isDirectory: entry.isDirectory,
          path: name,
        };
      }),
    [visibleEntries],
  );
  const resolvedIcons = useResolvedFileSystemIcons(space, iconTargets);

  const candidates = useMemo(
    () =>
      visibleEntries.map((entry) => {
        const name = normalizePromptFileCandidateName(entry.name);
        return createPromptFileCandidate(entry, fileIconFor(name, entry.isDirectory), resolvedIcons.get(name));
      }),
    [fileIconFor, resolvedIcons, visibleEntries],
  );

  const isLoading = rootFilesQuery.isLoading || (includeGitIgnoredFilter && gitStatusQuery.isLoading);
  const isError = rootFilesQuery.isError || (includeGitIgnoredFilter && gitStatusQuery.isError);
  const rawError = rootFilesQuery.error ?? (includeGitIgnoredFilter ? gitStatusQuery.error : null);
  const errorDetail = rawError?.message?.trim();

  return {
    candidates,
    isLoading,
    isError,
    errorMessage: isError ? (errorDetail ? `${ROOT_PROMPT_FILE_CANDIDATES_ERROR_MESSAGE} ${errorDetail}` : ROOT_PROMPT_FILE_CANDIDATES_ERROR_MESSAGE) : null,
    emptyMessage: !isLoading && !isError && candidates.length === 0 ? ROOT_PROMPT_FILE_CANDIDATES_EMPTY_MESSAGE : null,
    loadingMessage: isLoading ? ROOT_PROMPT_FILE_CANDIDATES_LOADING_MESSAGE : null,
    recoveryLabel: isError ? ROOT_PROMPT_FILE_CANDIDATES_RECOVERY_LABEL : null,
  };
}

export function useRootPromptFileCandidates(space: AppearanceSpace = 'code', options: RootPromptFileCandidatesOptions = {}): PromptFileCandidate[] {
  return useRootPromptFileCandidatesState(space, options).candidates;
}
