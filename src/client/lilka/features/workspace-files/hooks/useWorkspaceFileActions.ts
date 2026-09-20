import { useCallback, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { WorkspaceFileActionSettledHandler, WorkspaceFileEntry } from '../types';
import { joinWorkspacePath, suggestedDuplicatePath, workspaceFileName, workspaceFileParentPath } from '../workspaceFilePath.helpers';

interface WorkspaceFileActionDialogs {
  alert?: (message: string) => void;
  confirm?: (message: string) => boolean;
  prompt?: (message: string, defaultValue?: string) => string | null;
}

interface UseWorkspaceFileActionsOptions extends WorkspaceFileActionDialogs {
  beginWrite?: () => () => void;
  onActionSettled?: WorkspaceFileActionSettledHandler;
  onPathCreated?: (path: string, isDirectory: boolean) => void;
  onPathDeleted?: (path: string) => void;
  onPathMoved?: (sourcePath: string, destinationPath: string, isDirectory: boolean) => void;
  projectRoot?: string;
}

async function copyToClipboard(text: string): Promise<void> {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
  await navigator.clipboard.writeText(text);
}

async function pathExists(path: string, projectRoot?: string): Promise<boolean> {
  try {
    await trpcClient.filesystemRouter.getFileStat.query({ path, projectRoot });
    return true;
  } catch {
    return false;
  }
}

async function nextAvailableDuplicatePath(path: string, projectRoot?: string): Promise<string> {
  for (let index = 1; index < 1000; index += 1) {
    const candidate = suggestedDuplicatePath(path, index);
    if (!(await pathExists(candidate, projectRoot))) return candidate;
  }
  throw new Error(uiText('workspace-files.could.not.find.an.available.name.for.the.duplicate.8779f8'));
}

export function useWorkspaceFileActions(options: UseWorkspaceFileActionsOptions = {}) {
  const { projectRoot } = options;
  const utils = trpc.useUtils();
  const [isRunning, setIsRunning] = useState(false);

  const alertUser = useCallback(
    (message: string) => {
      if (options.alert) options.alert(message);
      else if (typeof window !== 'undefined') window.alert(message);
    },
    [options],
  );

  const confirmUser = useCallback(
    (message: string): boolean => {
      if (options.confirm) return options.confirm(message);
      if (typeof window === 'undefined') return false;
      return window.confirm(message);
    },
    [options],
  );

  const promptUser = useCallback(
    (message: string, defaultValue?: string): string | null => {
      if (options.prompt) return options.prompt(message, defaultValue);
      if (typeof window === 'undefined') return null;
      return window.prompt(message, defaultValue);
    },
    [options],
  );

  const settle = useCallback(async () => {
    void utils.filesystemRouter.listDirectory.invalidate();
    void utils.filesystemRouter.getFileStat.invalidate();
    void utils.gitStatusRouter.queryGitStatus.invalidate();
    await options.onActionSettled?.();
  }, [options, utils]);

  const run = useCallback(
    async (operation: () => Promise<void>) => {
      const endWrite = options.beginWrite?.();
      try {
        setIsRunning(true);
        await operation();
        await settle();
      } catch (error) {
        alertUser(error instanceof Error ? error.message : String(error));
      } finally {
        setIsRunning(false);
        endWrite?.();
      }
    },
    [alertUser, options.beginWrite, settle],
  );

  const rename = useCallback(
    async (entry: WorkspaceFileEntry, providedName?: string) => {
      const nextName = (providedName ?? promptUser(uiText('code.new.name.2aab7b'), entry.name))?.trim();
      if (!nextName || nextName === entry.name) return;
      const destination = joinWorkspacePath(workspaceFileParentPath(entry.path), nextName);
      await run(async () => {
        await trpcClient.filesystemRouter.movePath.mutate({ sourcePath: entry.path, destinationPath: destination, projectRoot });
        options.onPathMoved?.(entry.path, destination, entry.isDirectory);
      });
    },
    [options, promptUser, run, projectRoot],
  );

  const deleteEntry = useCallback(
    async (entry: WorkspaceFileEntry, confirmed = false) => {
      const label = entry.isDirectory ? uiText('components.folder.46139b') : uiText('components.file.df562e');
      if (!confirmed && !confirmUser(uiText('workspace-files.delete.this.action.cannot.be.undone.dcf73b', { value0: label, value1: entry.name }))) return;
      await run(async () => {
        if (entry.isDirectory) await trpcClient.filesystemRouter.deleteDirectory.mutate({ path: entry.path, projectRoot });
        else await trpcClient.filesystemRouter.deleteFile.mutate({ path: entry.path, projectRoot });
        options.onPathDeleted?.(entry.path);
      });
    },
    [confirmUser, options, run, projectRoot],
  );

  const duplicate = useCallback(
    async (entry: WorkspaceFileEntry) => {
      const destination = await nextAvailableDuplicatePath(entry.path, projectRoot);
      await run(async () => {
        await trpcClient.filesystemRouter.copyPath.mutate({ sourcePath: entry.path, destinationPath: destination, projectRoot });
        options.onPathCreated?.(destination, entry.isDirectory);
      });
    },
    [options, run, projectRoot],
  );

  const createFile = useCallback(
    async (directory: WorkspaceFileEntry) => {
      if (!directory.isDirectory) return;
      const name = promptUser(uiText('workspace-files.new.file.name.90bf47'), 'untitled.txt')?.trim();
      if (!name) return;
      const path = joinWorkspacePath(directory.path, name);
      await run(async () => {
        await trpcClient.filesystemRouter.writeFile.mutate({ path, content: '', projectRoot });
        options.onPathCreated?.(path, false);
      });
    },
    [options, promptUser, run, projectRoot],
  );

  const createFolder = useCallback(
    async (directory: WorkspaceFileEntry) => {
      if (!directory.isDirectory) return;
      const name = promptUser(uiText('workspace-files.new.folder.name.1f94e1'), uiText('code.new.folder.3a0708'))?.trim();
      if (!name) return;
      const path = joinWorkspacePath(directory.path, name);
      await run(async () => {
        await trpcClient.filesystemRouter.createDirectory.mutate({ path, projectRoot });
        options.onPathCreated?.(path, true);
      });
    },
    [options, promptUser, run, projectRoot],
  );

  const copyPath = useCallback(
    async (path: string) => {
      try {
        await copyToClipboard(path);
      } catch {
        alertUser(uiText('workspace-files.could.not.copy.to.clipboard.2af10d'));
      }
    },
    [alertUser],
  );

  const copyName = useCallback(
    async (entry: WorkspaceFileEntry) => {
      await copyPath(workspaceFileName(entry.path));
    },
    [copyPath],
  );

  return {
    rename,
    deleteEntry,
    duplicate,
    createFile,
    createFolder,
    copyPath,
    copyName,
    isRunning,
  };
}
