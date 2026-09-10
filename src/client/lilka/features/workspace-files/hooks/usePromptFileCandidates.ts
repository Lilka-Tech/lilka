import { useMemo } from 'react';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import type { PromptFileCandidate } from '@/client/lilka/components/molecules/PromptAssist';
import { type FileSystemIconTarget, useFileSystemIconResolver, useResolvedFileSystemIcons } from '@/client/lilka/features/appearance/hooks';
import { createGitIgnoredPathMatcher, type GitIgnoreStatusEntry } from '@/client/lilka/features/workspace-files/gitIgnorePathMatcher';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { AppearanceSpace, ResolvedIcon } from '@/server/shared/schemas/appearance-schemas';

const ROOT_PROMPT_FILE_CANDIDATES_STALE_TIME_MS = 30_000;
const ROOT_PROMPT_FILE_CANDIDATES_LIMIT = 100;
const ROOT_PROMPT_FILE_CANDIDATES_EMPTY_MESSAGE = uiText('workspace-files.no.root.files.available.to.attach.to.the.prompt.c56c42');
const ROOT_PROMPT_FILE_CANDIDATES_ERROR_MESSAGE = uiText('workspace-files.could.not.load.workspace.files.for.promptassist.950e28');
const ROOT_PROMPT_FILE_CANDIDATES_LOADING_MESSAGE = uiText('workspace-files.loading.workspace.files.for.promptassist.d9c494');
const ROOT_PROMPT_FILE_CANDIDATES_RECOVERY_LABEL = uiText('workspace-files.try.reloading.workspace.files.ae8cb4');

export interface RootPromptFileCandidatesOptions {
  includeGitIgnoredFilter?: boolean;
  promptValue?: string;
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
  return isValidPromptFileCandidateName(name) && !isHiddenPromptFileCandidateName(name) && !isGitIgnoredPath(name);
}

export function getPromptMentionDirectory(promptValue: string | undefined): string {
  const match = /(^|\s)@([^\s]*)$/.exec(promptValue ?? '');
  const rawPath = match?.[2] ?? '';
  const slashIndex = rawPath.lastIndexOf('/');
  return slashIndex < 0 ? '' : rawPath.slice(0, slashIndex).replace(/^\/+|\/+$/g, '');
}

export function createPromptFileCandidate(
  entry: PromptDirectoryEntry,
  icon: IconName,
  resolvedIcon: ResolvedIcon | undefined,
  parentPath = '',
): PromptFileCandidate {
  const name = normalizePromptFileCandidateName(entry.name);
  const path = parentPath ? `${parentPath}/${name}` : name;
  return {
    path,
    name,
    isDirectory: entry.isDirectory,
    icon,
    resolvedIcon,
  };
}

function comparePromptDirectoryEntries(a: PromptDirectoryEntry, b: PromptDirectoryEntry): number {
  return normalizePromptFileCandidateName(a.name).localeCompare(normalizePromptFileCandidateName(b.name), UI_LOCALE, { sensitivity: 'base' });
}

export function useRootPromptFileCandidatesState(
  space: AppearanceSpace = 'code',
  options: RootPromptFileCandidatesOptions = {},
): RootPromptFileCandidatesState {
  const includeGitIgnoredFilter = options.includeGitIgnoredFilter ?? true;
  const projectRootRequired = options.projectRootRequired ?? false;
  const projectRoot = options.projectRoot;
  const promptDirectory = getPromptMentionDirectory(options.promptValue);
  const directoryPath = promptDirectory ? `${projectRoot || '.'}/${promptDirectory}` : projectRoot || '.';
  const rootFilesQuery = trpc.filesystemRouter.listDirectory.useQuery(
    { path: directoryPath, projectRoot: projectRoot || undefined },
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
        return createPromptFileCandidate(entry, fileIconFor(name, entry.isDirectory), resolvedIcons.get(name), promptDirectory);
      }),
    [fileIconFor, promptDirectory, resolvedIcons, visibleEntries],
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
