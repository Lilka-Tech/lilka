import { trpc } from '@/client/lilka/service';

export const useCronValidation = (cronExpression: string) => {
  const { refetch: validateCron } = trpc.triggerRouter.validateCronExpression.useQuery(
    cronExpression,
    { enabled: false },
  );
  return { validateCron };
};
