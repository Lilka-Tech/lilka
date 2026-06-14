import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { TaskImprovementSignalContract } from '../contracts/improvement-signal.contract';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import type { UpdateTaskInput } from '../types/task.types';

@Injectable()
export class UpdateTaskUseCase {
  constructor(
    private readonly taskRepository: TaskRepository,
    @InjectPinoLogger(UpdateTaskUseCase.name)
    private readonly logger: PinoLogger,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    @Optional() private readonly improvementSignals?: TaskImprovementSignalContract,
    @Optional() private readonly fireEventTrigger?: FireEventTriggerUseCase,
  ) {}

  async execute(data: UpdateTaskInput): Promise<TaskEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id: data.id })}`);
    try {
      const task = await this.taskRepository.update(data);
      if (!task) {
        this.logger.warn(`error=Task ${data.id} not found for update`);
      } else {
        await this.captureStepValidationSignals(task, data);
        if (data.status === TaskStatus.COMPLETED) {
          this.fireEventTrigger?.execute(TriggerType.TASK_COMPLETE, `Task ${task.id} completed.`).catch(() => {});
        }
      }
      this.logger.info(`completed`);
      return task;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }

  private async captureStepValidationSignals(task: TaskEntity, data: UpdateTaskInput): Promise<void> {
    if (!this.improvementSignals || !data.stepExecutions?.length) return;

    // Prevent recursion: SYSTEM agents (Memory Manager, Improvement Manager) must not emit signals
    if (task.agentId) {
      const agent = await this.agentRepo.findOne({ where: { id: task.agentId as UUID }, select: ['type'] });
      if (agent?.type === AgentType.SYSTEM) return;
    }

    for (const record of data.stepExecutions) {
      const validation = record.validation;
      if (!validation || validation.status === 'pending') continue;
      await this.improvementSignals.createStepValidationSignal({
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
