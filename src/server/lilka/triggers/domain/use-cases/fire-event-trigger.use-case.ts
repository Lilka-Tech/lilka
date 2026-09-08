import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { SystemBehaviorService } from '@/server/lilka/system-behaviors/application/services/system-behavior.service';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TaskExecutionContract } from '../contracts/task-execution.contract';
import { TriggerRepository } from '../repositories/trigger.repository';
import { TriggerScopePolicyService } from '../services/trigger-scope-policy.service';
import { createTriggerExecutionEnvelope, type TriggerSourceRefs } from '../types/trigger-execution.types';

@Injectable()
export class FireEventTriggerUseCase {
  constructor(
    @InjectPinoLogger(FireEventTriggerUseCase.name)
    private readonly logger: PinoLogger,
    private readonly triggerRepository: TriggerRepository,
    private readonly taskExecution: TaskExecutionContract,
    private readonly triggerScopePolicy: TriggerScopePolicyService,
    @Optional() @InjectRepository(AgentEntity) private readonly agents?: Repository<AgentEntity>,
    @Optional() private readonly systemBehaviors?: SystemBehaviorService,
  ) {}

  async execute(event: { type: TriggerType; projectId: string; context?: string; source?: TriggerSourceRefs; firedAt?: Date }): Promise<void> {
    const { type: eventType, projectId, context } = event;
    const triggers = await this.triggerRepository.findByProjectAndType(projectId, eventType);
    if (!triggers.length) return;

    this.logger.info({ eventType, count: triggers.length }, 'Firing event triggers');

    const input = context ?? `Event trigger fired: ${eventType}`;

    for (const trigger of triggers) {
      if (!trigger.isActive) continue;
      try {
        await this.triggerScopePolicy.assertRunnable(trigger);
      } catch (error) {
        this.logger.warn({ triggerId: trigger.id, projectId, reason: error instanceof Error ? error.message : String(error) }, 'Skipping stale event trigger');
        continue;
      }

      const taskContext = {
        projectId,
        triggerExecution: createTriggerExecutionEnvelope({ triggerId: trigger.id, type: eventType, projectId, firedAt: event.firedAt, source: event.source }),
      };

      if (trigger.agentId) {
        const agent = await this.agents?.findOne({ where: { id: trigger.agentId as never } });
        if (agent?.name === 'Conversation Titler' && this.systemBehaviors) {
          const behavior = await this.systemBehaviors.resolve('conversation-title', projectId);
          if (!behavior.enabled) continue;
        }
        const [task, err] = await this.taskExecution.createAgentTask(trigger.agentId, input, taskContext);
        if (err) {
          this.logger.error({ triggerId: trigger.id, error: err.message }, 'Failed to create agent task for event trigger');
          continue;
        }
        if (task) this.taskExecution.executeSafely(task.id);
      } else if (trigger.agencyId) {
        const [task, err] = await this.taskExecution.createAgencyTask(trigger.agencyId, input, taskContext);
        if (err) {
          this.logger.error({ triggerId: trigger.id, error: err.message }, 'Failed to create agency task for event trigger');
          continue;
        }
        if (task) this.taskExecution.executeSafely(task.id);
      }
    }
  }
}
