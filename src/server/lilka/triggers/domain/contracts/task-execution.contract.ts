import type { Result } from '@/server/shared/types/result-helper.type';
import type { TriggeredTaskContext } from '../types/trigger-execution.types';

export abstract class TaskExecutionContract {
  abstract createAgencyTask(agencyId: string, input: string, context?: TriggeredTaskContext): Promise<Result<{ id: string }>>;
  abstract createAgentTask(agentId: string, input: string, context?: TriggeredTaskContext): Promise<Result<{ id: string }>>;
  abstract executeSafely(taskId: string): void;
  abstract execute(taskId: string): Promise<void>;
}
