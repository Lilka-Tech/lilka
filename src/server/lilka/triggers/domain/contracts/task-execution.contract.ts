import type { Result } from '@/server/shared/types/result-helper.type';

export abstract class TaskExecutionContract {
  abstract createAgencyTask(agencyId: string, input: string): Promise<Result<{ id: string }>>;
  abstract createAgentTask(agentId: string, input: string): Promise<Result<{ id: string }>>;
  abstract executeSafely(taskId: string): void;
}
