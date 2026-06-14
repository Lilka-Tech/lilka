import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { InactivityDebounceService } from '@/server/lilka/scheduler/domain/services/inactivity-debounce.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { ImprovementPolicyEntity } from '../entities/improvement-policy.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { SignalEvaluatorService } from './signal-evaluator.service';

@Injectable()
export class ImprovementSchedulerService implements OnApplicationBootstrap {
  private running = false;
  private readonly tickBound = () => this.tick();

  constructor(
    @InjectPinoLogger(ImprovementSchedulerService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(TaskEntity)
    private readonly taskRepo: Repository<TaskEntity>,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    private readonly repository: ImprovementRepository,
    private readonly evaluator: SignalEvaluatorService,
    private readonly debounce: InactivityDebounceService,
  ) {}

  async onApplicationBootstrap() {
    const policy = await this.repository.resolvePolicy({ scopeType: MemoryScopeType.USER, scopeId: null });
    this.configureFromPolicy(policy);
  }

  configureFromPolicy(policy: Pick<ImprovementPolicyEntity, 'evaluationEnabled' | 'inactivityTimeoutMinutes'>): void {
    const enabled = policy.evaluationEnabled !== false;
    const timeout = policy.inactivityTimeoutMinutes ?? 10;
    this.debounce.register(timeout, enabled, this.tickBound);
    this.logger.info(`Improvement scheduler configured: enabled=${enabled}, inactivity=${timeout}min`);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.processConversations();
    } catch (error) {
      this.logger.error(`Scheduler tick failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async processConversations(): Promise<void> {
    const conversationIds = await this.repository.findConversationIdsWithUnprocessedSignals();
    if (conversationIds.length === 0) return;

    for (const conversationId of conversationIds) {
      const conversation = await this.conversationRepo.findOne({ where: { id: conversationId as UUID } });
      if (!conversation) continue;

      this.logger.info(`Processing conversation ${conversationId} after inactivity`);
      await this.recordEvaluationTask(conversationId as UUID, async () => this.evaluator.evaluateConversation(conversationId as UUID));
    }
  }

  private async recordEvaluationTask(conversationId: UUID, run: () => Promise<Array<{ id: UUID; title: string }>>): Promise<void> {
    const agent = await this.agentRepo.findOne({ where: [{ name: 'Improvement Manager' }, { name: 'Self-Improvement' }] });
    const startedAt = new Date().toISOString();
    const input = `Improvement scheduler evaluated conversation ${conversationId} after inactivity timeout.`;
    const task = await this.taskRepo.save(
      this.taskRepo.create({
        type: TaskType.AGENT,
        status: TaskStatus.RUNNING,
        input,
        agentId: agent?.id ?? null,
        completedStepIds: [],
        stepExecutions: [
          {
            stepId: `improvement:${conversationId}`,
            stepName: 'Improvement evaluation',
            agentId: agent?.id ?? null,
            agentName: agent?.name ?? 'Improvement Manager',
            input,
            status: 'running',
            attempt: 1,
            startedAt,
          },
        ],
      }),
    );

    try {
      const proposals = await run();
      const output = `Improvement evaluation completed for conversation ${conversationId}. Proposals created: ${proposals.length}${
        proposals.length > 0 ? ` (${proposals.map((p) => p.title).join(', ')})` : ''
      }.`;
      await this.taskRepo.update(task.id, {
        status: TaskStatus.COMPLETED,
        output,
        stepExecutions: [
          {
            stepId: `improvement:${conversationId}`,
            stepName: 'Improvement evaluation',
            agentId: agent?.id ?? null,
            agentName: agent?.name ?? 'Improvement Manager',
            input,
            output,
            status: 'completed',
            attempt: 1,
            startedAt,
            completedAt: new Date().toISOString(),
          },
        ],
      });
    } catch (error) {
      const output = error instanceof Error ? error.message : String(error);
      await this.taskRepo.update(task.id, {
        status: TaskStatus.FAILED,
        output,
        stepExecutions: [
          {
            stepId: `improvement:${conversationId}`,
            stepName: 'Improvement evaluation',
            agentId: agent?.id ?? null,
            agentName: agent?.name ?? 'Improvement Manager',
            input,
            output,
            status: 'failed',
            attempt: 1,
            startedAt,
            completedAt: new Date().toISOString(),
          },
        ],
      });
      throw error;
    }
  }
}
