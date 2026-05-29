import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateImprovementSignalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-signal.use-case';
import { ImprovementSignalType } from '@/server/shared/enums/improvements/improvement-signal-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { UpdateTaskInput } from '../types/task.types';

@Injectable()
export class UpdateTaskUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    @InjectPinoLogger(UpdateTaskUseCase.name)
    private readonly logger: PinoLogger,
    @Optional() private readonly createImprovementSignalUseCase?: CreateImprovementSignalUseCase,
  ) {}

  async execute(data: UpdateTaskInput): Promise<TaskEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const task = await this.taskRepository.update(data);
      if (!task) {
        this.logger.warn(`error=Task ${data.id} not found for update`);
      } else {
        await this.captureStepValidationSignals(task, data);
      }
      this.logger.info(`completed`);
      return task;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async captureStepValidationSignals(task: TaskEntity, data: UpdateTaskInput): Promise<void> {
    if (!this.createImprovementSignalUseCase || !data.stepExecutions?.length) return;

    for (const record of data.stepExecutions) {
      const validation = record.validation;
      if (!validation || validation.status === 'pending') continue;
      await this.createImprovementSignalUseCase.execute({
        type: ImprovementSignalType.STEP_VALIDATION,
        scopeType: record.agentId ? MemoryScopeType.AGENT : task.agencyId ? MemoryScopeType.AGENCY : MemoryScopeType.USER,
        scopeId: (record.agentId ?? task.agencyId ?? null) as UUID | null,
        content: validation.feedback?.trim() || `Step ${record.stepName} validation changed to ${validation.status}`,
        source: 'task.updateTask.validation',
        taskId: task.id as UUID,
        stepId: record.stepId as UUID,
        metadata: {
          status: validation.status,
          feedback: validation.feedback ?? null,
          attempt: record.attempt ?? null,
          input: record.input,
          output: record.output ?? null,
        },
      });
    }
  }
}
