import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { InactivityDebounceService } from '@/server/lilka/scheduler/domain/services/inactivity-debounce.service';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { MemoryManagementConfig } from '../contracts/memory-management-ai.contract';
import { MemoryRepository } from '../repositories/memory.repository';
import { MemoryConsolidationEvaluatorService } from './memory-consolidation-evaluator.service';
import { MemoryExtractionEvaluatorService } from './memory-extraction-evaluator.service';

@Injectable()
export class MemoryExtractionSchedulerService implements OnApplicationBootstrap {
  private running = false;
  private readonly tickBound = () => this.tick();

  constructor(
    @InjectPinoLogger(MemoryExtractionSchedulerService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity)
    private readonly conversationRepo: Repository<ConversationEntity>,
    @InjectRepository(TaskEntity)
    private readonly taskRepo: Repository<TaskEntity>,
    private readonly memoryRepository: MemoryRepository,
    private readonly evaluator: MemoryExtractionEvaluatorService,
    private readonly consolidationEvaluator: MemoryConsolidationEvaluatorService,
    private readonly debounce: InactivityDebounceService,
  ) {}

  async onApplicationBootstrap() {
    const policy = await this.resolvePolicy();
    this.debounce.register(policy.inactivityTimeoutMinutes, policy.enabled, this.tickBound);
    this.logger.info(`Memory extraction scheduler configured: enabled=${policy.enabled}, inactivity=${policy.inactivityTimeoutMinutes}min`);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const policy = await this.resolvePolicy();
      if (!policy.enabled) return;

      const config = await this.evaluator.queryConfig();
      if (!config) {
        this.logger.warn('Memory extraction scheduler skipped: Memory Manager has no model configured');
        return;
      }

      await this.processInactiveConversations(policy.inactivityTimeoutMinutes, config);
      if (policy.consolidationEnabled) {
        await this.processMemoryConsolidation(config);
      }
    } catch (error) {
      this.logger.error(`Memory extraction scheduler tick failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async processInactiveConversations(inactivityTimeoutMinutes: number, config: MemoryManagementConfig): Promise<void> {
    const cutoff = new Date(Date.now() - inactivityTimeoutMinutes * 60_000);
    const rows = await this.conversationRepo
      .createQueryBuilder('conversation')
      .select('conversation.id', 'conversationId')
      .addSelect('MAX(message.createdAt)', 'sourceActivityAt')
      .innerJoin(MessageEntity, 'message', 'message.conversationId = conversation.id')
      .groupBy('conversation.id')
      .addGroupBy('conversation.updatedAt')
      .addGroupBy('conversation.lastMemoryExtractionAt')
      .having('MAX(message.createdAt) <= :cutoff', { cutoff })
      .andHaving('conversation.updatedAt <= :cutoff')
      .andHaving('(conversation.lastMemoryExtractionAt IS NULL OR conversation.lastMemoryExtractionAt < MAX(message.createdAt))')
      .orderBy('sourceActivityAt', 'ASC')
      .limit(20)
      .getRawMany<{ conversationId: string }>();

    for (const row of rows) {
      await this.recordExtractionTask({ id: row.conversationId } as ConversationEntity, inactivityTimeoutMinutes, config);
    }
  }

  private async processMemoryConsolidation(config: MemoryManagementConfig): Promise<void> {
    const scopes = await this.memoryRepository.queryScopesWithActiveMemories({
      scopeTypes: [MemoryScopeType.USER, MemoryScopeType.PROJECT, MemoryScopeType.AGENCY, MemoryScopeType.AGENT],
      take: 30,
    });

    for (const scope of scopes) {
      const setting = await this.memoryRepository.findScopeSetting(scope);
      if (setting?.enabled === false) continue;

      const profile = await this.memoryRepository.findProfile(scope);
      const lastConsolidationAt = this.latestDate(setting?.lastConsolidationAt ?? null, profile?.updatedAt ?? null);
      if (lastConsolidationAt && scope.latestMemoryAt <= lastConsolidationAt) continue;

      await this.recordConsolidationTask(scope, config);
    }
  }

  private async recordExtractionTask(conversation: ConversationEntity, inactivityTimeoutMinutes: number, config: MemoryManagementConfig): Promise<void> {
    const startedAt = new Date().toISOString();
    const input = `Memory scheduler evaluated conversation ${conversation.id} after ${inactivityTimeoutMinutes} minutes of inactivity.`;
    const task = await this.taskRepo.save(
      this.taskRepo.create({
        type: TaskType.AGENT,
        status: TaskStatus.RUNNING,
        input,
        agentId: config.agentId,
        completedStepIds: [],
        stepExecutions: [
          {
            stepId: `memory:${conversation.id}`,
            stepName: 'Memory extraction',
            agentId: config.agentId,
            agentName: 'Memory Manager',
            input,
            status: 'running',
            attempt: 1,
            startedAt,
          },
        ],
      }),
    );

    try {
      const result = await this.evaluator.evaluateConversation(conversation.id, config);
      if (result.processed) {
        await this.conversationRepo.update(conversation.id, { lastMemoryExtractionAt: new Date() });
      }
      const output = `Memory extraction completed for conversation ${conversation.id}. Changes: ${result.changes.length}.`;
      await this.taskRepo.update(task.id, {
        status: TaskStatus.COMPLETED,
        output,
        stepExecutions: [
          {
            stepId: `memory:${conversation.id}`,
            stepName: 'Memory extraction',
            agentId: config.agentId,
            agentName: 'Memory Manager',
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
            stepId: `memory:${conversation.id}`,
            stepName: 'Memory extraction',
            agentId: config.agentId,
            agentName: 'Memory Manager',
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

  private async recordConsolidationTask(
    scope: { scopeType: MemoryScopeType; scopeId?: string | null; latestMemoryAt: Date },
    config: MemoryManagementConfig,
  ): Promise<void> {
    const startedAt = new Date().toISOString();
    const scopeLabel = `${scope.scopeType}${scope.scopeId ? `/${scope.scopeId}` : ''}`;
    const input = `Memory scheduler consolidated principal memory for ${scopeLabel}.`;
    const task = await this.taskRepo.save(
      this.taskRepo.create({
        type: TaskType.AGENT,
        status: TaskStatus.RUNNING,
        input,
        agentId: config.agentId,
        completedStepIds: [],
        stepExecutions: [
          {
            stepId: `memory-consolidation:${scopeLabel}`,
            stepName: 'Memory consolidation',
            agentId: config.agentId,
            agentName: 'Memory Manager',
            input,
            status: 'running',
            attempt: 1,
            startedAt,
          },
        ],
      }),
    );

    try {
      const result = await this.consolidationEvaluator.consolidateScope(scope, config);
      if (result.processed) {
        await this.memoryRepository.upsertScopeSetting({ scopeType: scope.scopeType, scopeId: scope.scopeId ?? null, lastConsolidationAt: new Date() });
      }
      const output = `Memory consolidation completed for ${scopeLabel}. Changes: ${result.changes.length}.`;
      await this.taskRepo.update(task.id, {
        status: TaskStatus.COMPLETED,
        output,
        stepExecutions: [
          {
            stepId: `memory-consolidation:${scopeLabel}`,
            stepName: 'Memory consolidation',
            agentId: config.agentId,
            agentName: 'Memory Manager',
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
            stepId: `memory-consolidation:${scopeLabel}`,
            stepName: 'Memory consolidation',
            agentId: config.agentId,
            agentName: 'Memory Manager',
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

  private async resolvePolicy() {
    const setting = await this.memoryRepository.findScopeSetting({ scopeType: MemoryScopeType.USER, scopeId: null });
    const config = (setting?.config ?? {}) as Record<string, unknown>;
    return {
      enabled: typeof config.autoExtractionEnabled === 'boolean' ? config.autoExtractionEnabled : true,
      inactivityTimeoutMinutes:
        typeof config.inactivityTimeoutMinutes === 'number' && config.inactivityTimeoutMinutes > 0 ? config.inactivityTimeoutMinutes : 10,
      consolidationEnabled: typeof config.autoConsolidationEnabled === 'boolean' ? config.autoConsolidationEnabled : true,
    };
  }

  private latestDate(...dates: Array<Date | null>): Date | null {
    const timestamps = dates.filter((d): d is Date => Boolean(d)).map((d) => d.getTime());
    return timestamps.length === 0 ? null : new Date(Math.max(...timestamps));
  }
}
