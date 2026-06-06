import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import * as cron from 'node-cron';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { ImprovementPolicyEntity } from '../entities/improvement-policy.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';
import { SignalEvaluatorService } from './signal-evaluator.service';

@Injectable()
export class ImprovementSchedulerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private job: ReturnType<typeof cron.schedule> | null = null;
  private running = false;
  private cronExpression: string | null = null;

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
  ) {}

  async onApplicationBootstrap() {
    const policy = await this.repository.resolvePolicy({ scopeType: MemoryScopeType.USER, scopeId: null });
    this.configureFromPolicy(policy);
  }

  onApplicationShutdown() {
    this.job?.stop();
    this.logger.info('Improvement scheduler stopped');
  }

  configureFromPolicy(policy: Pick<ImprovementPolicyEntity, 'evaluationEnabled' | 'evaluationCronExpression'>): void {
    const expression = policy.evaluationCronExpression ?? '*/2 * * * *';
    const enabled = policy.evaluationEnabled !== false;

    this.job?.stop();
    this.job = null;
    this.cronExpression = enabled ? expression : null;

    if (!enabled) {
      this.logger.info('Improvement scheduler disabled by policy');
      return;
    }

    if (!cron.validate(expression)) {
      this.logger.error(`Improvement scheduler policy has invalid cron expression: ${expression}`);
      return;
    }

    this.job = cron.schedule(expression, () => this.tick());
    this.job.start();
    this.logger.info(`Improvement scheduler started (${expression})`);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.processInactiveConversations();
    } catch (error) {
      this.logger.error(`Scheduler tick failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async processInactiveConversations(): Promise<void> {
    const conversationIds = await this.repository.findConversationIdsWithUnprocessedSignals();
    if (conversationIds.length === 0) return;

    const defaultTimeout = 10;

    for (const conversationId of conversationIds) {
      const conversation = await this.conversationRepo.findOne({ where: { id: conversationId as UUID } });
      if (!conversation) continue;

      const policy = await this.repository.resolvePolicy({ scopeType: 'conversation' as never, scopeId: conversationId as UUID });
      const timeout = policy.inactivityTimeoutMinutes ?? defaultTimeout;
      const cutoff = new Date(Date.now() - timeout * 60_000);

      if (conversation.updatedAt > cutoff) continue;

      this.logger.info(`Processing inactive conversation ${conversationId} (inactive > ${timeout}min)`);
      await this.recordEvaluationTask(conversationId as UUID, timeout, async () => this.evaluator.evaluateConversation(conversationId as UUID));
    }
  }

  private async recordEvaluationTask(
    conversationId: UUID,
    inactivityTimeoutMinutes: number,
    run: () => Promise<Array<{ id: UUID; title: string }>>,
  ): Promise<void> {
    const agent = await this.agentRepo.findOne({ where: [{ name: 'Improvement Manager' }, { name: 'Self-Improvement' }] });
    const startedAt = new Date().toISOString();
    const input = `Improvement scheduler evaluated conversation ${conversationId} after ${inactivityTimeoutMinutes} minutes of inactivity. Schedule: ${this.cronExpression ?? 'manual'}`;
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
        proposals.length > 0 ? ` (${proposals.map((proposal) => proposal.title).join(', ')})` : ''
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
