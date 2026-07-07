import { trpc } from '@/client/lilka/service';

export function useGoalConversationStream(_conversationId: string | undefined) {
  const goalQuery = trpc.goalRouter.queryGoals.useQuery({ status: 'active' }, { enabled: Boolean(_conversationId), refetchInterval: 5000 });

  const goals = goalQuery.data ?? [];
  const goal = goals.length > 0 ? goals[0] : null;

  return {
    goal,
    isLoading: goalQuery.isLoading,
    error: goalQuery.error ?? null,
  };
}
