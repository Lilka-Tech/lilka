import { trpc } from '@/client/lilka/service';

export const useCronValidation = (cronExpression: string) => {
  const { refetch: validateCron } = trpc.triggerRouter.validateCronExpression.useQuery({ expression: cronExpression }, { enabled: false });
  return { validateCron };
};
