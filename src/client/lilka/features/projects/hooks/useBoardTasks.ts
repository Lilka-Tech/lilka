import { trpc } from '@/client/lilka/service';

export function useBoardTasks(projectId: string) {
  const utils = trpc.useUtils();
  const list = trpc.boardTaskRouter.listBoardTasksByProject.useQuery({ projectId });
  const invalidate = () => utils.boardTaskRouter.listBoardTasksByProject.invalidate({ projectId });

  const create = trpc.boardTaskRouter.createBoardTask.useMutation({ onSuccess: invalidate });
  const updateStatus = trpc.boardTaskRouter.updateBoardTaskStatus.useMutation({ onSuccess: invalidate });
  const dispatch = trpc.boardTaskRouter.dispatchBoardTask.useMutation({ onSuccess: invalidate });

  return {
    tasks: list.data ?? [],
    isLoading: list.isLoading,
    create,
    updateStatus,
    dispatch,
  };
}

export type UseBoardTasksReturn = ReturnType<typeof useBoardTasks>;
