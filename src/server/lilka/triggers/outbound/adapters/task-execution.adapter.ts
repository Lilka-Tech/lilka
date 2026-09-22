import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { ExecuteTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/execute-task.use-case';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import { assertGenerationAllowed } from '@/server/shared/modules/ai/generation-execution-policy';
import type { Result } from '@/server/shared/types/result-helper.type';
import { TaskExecutionContract } from '../../domain/contracts/task-execution.contract';
import type { TriggeredTaskContext } from '../../domain/types/trigger-execution.types';

@Injectable()
export class TaskExecutionAdapter implements TaskExecutionContract {
  constructor(
    @InjectPinoLogger(TaskExecutionAdapter.name)
    private readonly logger: PinoLogger,
    private readonly moduleRef: ModuleRef,
  ) {}

  async createAgencyTask(agencyId: string, input: string, context?: TriggeredTaskContext): Promise<Result<{ id: string }>> {
    assertGenerationAllowed('queued_task_dispatch');
    this.logger.info({ agencyId, input }, 'Creating agency task');
    try {
      const result = await this.createTaskUseCase().execute({
        type: TaskType.AGENCY,
        agencyId,
        input,
        ...(context ? { projectId: context.projectId, triggerExecution: context.triggerExecution } : {}),
        autoStart: false,
        executionVenue: 'local',
      });
      const taskId = result.cloudTask?.id ?? result.task?.id ?? null;
      if (!taskId) {
        this.logger.error({ agencyId, input }, 'Failed to create agency task');
        return [null, new Error('Failed to create task')];
      }
      this.logger.info({ taskId }, 'Agency task created');
      return [{ id: taskId }, null];
    } catch (error) {
      const taskError = error instanceof Error ? error : new Error(String(error));
      this.logger.error({ agencyId, input, error: taskError.message }, 'Failed to create agency task');
      return [null, taskError];
    }
  }

  async createAgentTask(agentId: string, input: string, context?: TriggeredTaskContext): Promise<Result<{ id: string }>> {
    assertGenerationAllowed('queued_task_dispatch');
    this.logger.info({ agentId, input }, 'Creating agent task');
    try {
      const result = await this.createTaskUseCase().execute({
        type: TaskType.AGENT,
        agentId,
        input,
        ...(context ? { projectId: context.projectId, triggerExecution: context.triggerExecution } : {}),
        autoStart: false,
      });
      if (!result.task) {
        this.logger.error({ agentId, input }, 'Failed to create agent task');
        return [null, new Error('Failed to create task')];
      }
      this.logger.info({ taskId: result.task.id }, 'Agent task created');
      return [{ id: result.task.id }, null];
    } catch (error) {
      const taskError = error instanceof Error ? error : new Error(String(error));
      this.logger.error({ agentId, input, error: taskError.message }, 'Failed to create agent task');
      return [null, taskError];
    }
  }

  executeSafely(taskId: string): void {
    assertGenerationAllowed('queued_task_dispatch');
    this.logger.info({ taskId }, 'Executing task safely');
    void this.execute(taskId).catch((err) => {
      const stack = err instanceof Error ? err.stack || err.message : String(err);
      this.logger.error(`Execution error for task ${taskId}: ${stack}`, err);
    });
  }

  async execute(taskId: string): Promise<void> {
    this.logger.info({ taskId }, 'Executing task');
    await this.executeTaskUseCase().execute(taskId);
  }

  private createTaskUseCase(): CreateTaskUseCase {
    return this.moduleRef.get(CreateTaskUseCase, { strict: false });
  }

  private executeTaskUseCase(): ExecuteTaskUseCase {
    return this.moduleRef.get(ExecuteTaskUseCase, { strict: false });
  }
}
