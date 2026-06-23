import { trpc } from '@/client/lilka/service';

export function useConversationTemplates(projectId: string) {
  const utils = trpc.useUtils();
  const list = trpc.conversationTemplateRouter.listByProject.useQuery({ projectId });
  const invalidate = () => utils.conversationTemplateRouter.listByProject.invalidate({ projectId });

  const create = trpc.conversationTemplateRouter.create.useMutation({ onSuccess: invalidate });
  const update = trpc.conversationTemplateRouter.update.useMutation({ onSuccess: invalidate });
  const remove = trpc.conversationTemplateRouter.delete.useMutation({ onSuccess: invalidate });

  return {
    templates: list.data ?? [],
    isLoading: list.isLoading,
    create,
    update,
    remove,
  };
}
