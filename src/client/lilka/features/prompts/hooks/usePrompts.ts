import { useMemo } from 'react';
import { trpc } from '@/client/lilka/service';

export function usePrompts(projectId: string) {
  const utils = trpc.useUtils();

  const list = trpc.promptRouter.queryPromptsQuery.useQuery({ projectId }, { enabled: !!projectId });

  const invalidate = () => utils.promptRouter.queryPromptsQuery.invalidate({ projectId });

  const create = trpc.promptRouter.createPromptMutation.useMutation({
    onSuccess: invalidate,
  });

  const update = trpc.promptRouter.updatePromptMutation.useMutation({
    onSuccess: invalidate,
  });

  const remove = trpc.promptRouter.deletePromptMutation.useMutation({
    onSuccess: invalidate,
  });

  const createVersion = trpc.promptRouter.createPromptVersionMutation.useMutation({
    onSuccess: (version, variables) => {
      utils.promptRouter.listPromptVersionsQuery.invalidate({ promptId: variables.promptId });
    },
  });

  const activateVersion = trpc.promptRouter.activatePromptVersionMutation.useMutation({
    onSuccess: (_, variables) => {
      // we'd need promptId to invalidate the list, but it's not in variables.
      // easiest is to invalidate all or just rely on parent component.
      utils.promptRouter.listPromptVersionsQuery.invalidate();
    },
  });

  const prompts = useMemo(() => list.data ?? [], [list.data]);

  return {
    prompts,
    isLoading: list.isLoading,
    isError: list.isError,
    error: list.error,
    refetch: list.refetch,
    create,
    update,
    remove,
    createVersion,
    activateVersion,
  };
}

export function usePromptVersions(promptId: string) {
  const utils = trpc.useUtils();

  const list = trpc.promptRouter.listPromptVersionsQuery.useQuery({ promptId }, { enabled: !!promptId });

  const versions = useMemo(() => list.data ?? [], [list.data]);

  return {
    versions,
    isLoading: list.isLoading,
    isError: list.isError,
    error: list.error,
    refetch: list.refetch,
  };
}
