import { useCallback } from 'react';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { WorkspaceFileActionSettledHandler, WorkspaceFileEntry } from '../types';
import { joinWorkspacePath, suggestedDuplicatePath, workspaceFileName, workspaceFileParentPath } from '../workspaceFilePath.helpers';

interface WorkspaceFileActionDialogs {
  alert?: (message: string) => void;
  confirm?: (message: string) => boolean;
  prompt?: (message: string, defaultValue?: string) => string | null;
}

interface UseWorkspaceFileActionsOptions extends WorkspaceFileActionDialogs {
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
  throw new Error('Não foi possível encontrar um nome disponível para duplicar.');
}

export function useWorkspaceFileActions(options: UseWorkspaceFileActionsOptions = {}) {
  const { projectRoot } = options;
  const utils = trpc.useUtils();
  const writeFileMutation = trpc.filesystemRouter.writeFile.useMutation();
  const createDirectoryMutation = trpc.filesystemRouter.createDirectory.useMutation();
  const movePathMutation = trpc.filesystemRouter.movePath.useMutation();
  const deleteFileMutation = trpc.filesystemRouter.deleteFile.useMutation();
  const deleteDirectoryMutation = trpc.filesystemRouter.deleteDirectory.useMutation();
  const copyPathMutation = trpc.filesystemRouter.copyPath.useMutation();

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
      try {
        await operation();
        await settle();
      } catch (error) {
        alertUser(error instanceof Error ? error.message : String(error));
      }
    },
    [alertUser, settle],
  );

  const rename = useCallback(
    async (entry: WorkspaceFileEntry) => {
      const nextName = promptUser('Novo nome', entry.name)?.trim();
      if (!nextName || nextName === entry.name) return;
      const destination = joinWorkspacePath(workspaceFileParentPath(entry.path), nextName);
      await run(async () => {
        await movePathMutation.mutateAsync({ sourcePath: entry.path, destinationPath: destination, projectRoot });
        options.onPathMoved?.(entry.path, destination, entry.isDirectory);
      });
    },
    [movePathMutation, options, promptUser, run, projectRoot],
  );

  const deleteEntry = useCallback(
    async (entry: WorkspaceFileEntry) => {
      const label = entry.isDirectory ? 'pasta' : 'arquivo';
      if (!confirmUser(`Excluir ${label} "${entry.name}"? Esta ação não pode ser desfeita.`)) return;
      await run(async () => {
        if (entry.isDirectory) await deleteDirectoryMutation.mutateAsync({ path: entry.path, projectRoot });
        else await deleteFileMutation.mutateAsync({ path: entry.path, projectRoot });
        options.onPathDeleted?.(entry.path);
      });
    },
    [confirmUser, deleteDirectoryMutation, deleteFileMutation, options, run, projectRoot],
  );

  const duplicate = useCallback(
    async (entry: WorkspaceFileEntry) => {
      const destination = await nextAvailableDuplicatePath(entry.path, projectRoot);
      await run(async () => {
        await copyPathMutation.mutateAsync({ sourcePath: entry.path, destinationPath: destination, projectRoot });
        options.onPathCreated?.(destination, entry.isDirectory);
      });
    },
    [copyPathMutation, options, run, projectRoot],
  );

  const createFile = useCallback(
    async (directory: WorkspaceFileEntry) => {
      if (!directory.isDirectory) return;
      const name = promptUser('Nome do novo arquivo', 'untitled.txt')?.trim();
      if (!name) return;
      const path = joinWorkspacePath(directory.path, name);
      await run(async () => {
        await writeFileMutation.mutateAsync({ path, content: '', projectRoot });
        options.onPathCreated?.(path, false);
      });
    },
    [options, promptUser, run, writeFileMutation, projectRoot],
  );

  const createFolder = useCallback(
    async (directory: WorkspaceFileEntry) => {
      if (!directory.isDirectory) return;
      const name = promptUser('Nome da nova pasta', 'Nova pasta')?.trim();
      if (!name) return;
      const path = joinWorkspacePath(directory.path, name);
      await run(async () => {
        await createDirectoryMutation.mutateAsync({ path, projectRoot });
        options.onPathCreated?.(path, true);
      });
    },
    [createDirectoryMutation, options, promptUser, run, projectRoot],
  );

  const copyPath = useCallback(
    async (path: string) => {
      try {
        await copyToClipboard(path);
      } catch {
        alertUser('Não foi possível copiar para a área de transferência.');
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
    isRunning:
      writeFileMutation.isPending ||
      createDirectoryMutation.isPending ||
      movePathMutation.isPending ||
      deleteFileMutation.isPending ||
      deleteDirectoryMutation.isPending ||
      copyPathMutation.isPending,
  };
}
