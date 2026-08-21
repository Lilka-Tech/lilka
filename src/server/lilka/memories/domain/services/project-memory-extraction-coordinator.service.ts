import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource, Repository } from 'typeorm';
import { MEMORY_MANAGER_PROMPT_VERSION } from '@/server/lilka/agents/outbound/seed/memory-manager-agent.prompt';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { MemoryExtractionStatus } from '@/server/shared/enums/memories/memory-extraction-status.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryRepository } from '../repositories/memory.repository';
import { MemoryExtractionEvaluatorService } from './memory-extraction-evaluator.service';

@Injectable()
export class ProjectMemoryExtractionCoordinatorService {
  private readonly inFlight = new Set<UUID>();

  constructor(
    @InjectPinoLogger(ProjectMemoryExtractionCoordinatorService.name) private readonly logger: PinoLogger,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
    private readonly evaluator: MemoryExtractionEvaluatorService,
    private readonly memories: MemoryRepository,
  ) {}

  schedule(conversationId: UUID): void {
    if (this.inFlight.has(conversationId)) return;
    this.inFlight.add(conversationId);
    setTimeout(() => {
      void this.run(conversationId).finally(() => this.inFlight.delete(conversationId));
    }, 0);
  }

  async scheduleLinkedTask(taskId: string): Promise<void> {
    const conversation = await this.conversations.findOne({ where: { linkedTaskId: taskId as UUID } });
    if (conversation) this.schedule(conversation.id);
  }

  async scheduleProjectPending(projectId: UUID): Promise<number> {
    const conversations = await this.conversations.find({ where: { projectId }, order: { updatedAt: 'ASC' } });
    const pending = conversations.filter(
      (conversation) =>
        conversation.memoryExtractionStatus === MemoryExtractionStatus.FAILED ||
        !conversation.memoryExtractionSourceUpdatedAt ||
        conversation.memoryExtractionSourceUpdatedAt.getTime() < conversation.updatedAt.getTime(),
    );
    for (const conversation of pending) this.schedule(conversation.id);
    return pending.length;
  }

  async run(conversationId: UUID): Promise<void> {
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    if (!conversation?.projectId) return;
    if (
      conversation.memoryExtractionSourceUpdatedAt &&
      conversation.memoryExtractionSourceUpdatedAt.getTime() >= conversation.updatedAt.getTime() &&
      [MemoryExtractionStatus.COMPLETED, MemoryExtractionStatus.SKIPPED].includes(conversation.memoryExtractionStatus)
    ) {
      return;
    }

    const sourceUpdatedAt = conversation.updatedAt;
    await this.updateStatus(conversationId, {
      memoryExtractionStatus: MemoryExtractionStatus.RUNNING,
      memoryExtractionAttemptedAt: new Date(),
      memoryExtractionError: null,
      memoryExtractionPolicyVersion: MEMORY_MANAGER_PROMPT_VERSION,
    });

    try {
      const result = await this.evaluator.evaluateConversation(conversationId);
      if (!result.processed) {
        await this.updateStatus(conversationId, {
          memoryExtractionStatus: MemoryExtractionStatus.FAILED,
          memoryExtractionError: result.skippedReason ?? 'memory-extraction-not-processed',
          memoryExtractionSummary: this.summary(result),
        });
        return;
      }

      const profile = await this.memories.findProfile({ scopeType: MemoryScopeType.PROJECT, scopeId: conversation.projectId });
      await this.updateStatus(conversationId, {
        memoryExtractionStatus: result.changes.length > 0 ? MemoryExtractionStatus.COMPLETED : MemoryExtractionStatus.SKIPPED,
        lastMemoryExtractionAt: new Date(),
        memoryExtractionSourceUpdatedAt: sourceUpdatedAt,
        memoryExtractionError: null,
        memoryExtractionSummary: this.summary(result),
        memoryExtractionProfileId: profile?.id ?? null,
        memoryExtractionProfileVersion: profile?.version ?? null,
      });
      this.logger.info(`Project memory extraction finished: conversation=${conversationId} project=${conversation.projectId} changes=${result.changes.length}`);
    } catch (error) {
      const message = this.errorMessage(error).slice(0, 4000);
      await this.updateStatus(conversationId, {
        memoryExtractionStatus: MemoryExtractionStatus.FAILED,
        memoryExtractionError: message,
        memoryExtractionSummary: { processed: false, changes: [], error: message },
      });
      this.logger.error(`Project memory extraction failed: conversation=${conversationId} project=${conversation.projectId} error=${message}`);
    }
  }

  private summary(result: Awaited<ReturnType<MemoryExtractionEvaluatorService['evaluateConversation']>>): Record<string, unknown> {
    return {
      processed: result.processed,
      skippedReason: result.skippedReason ?? null,
      changeCount: result.changes.length,
      changes: result.changes.map((change) => ({
        type: change.type,
        id: change.id ?? null,
        title: change.title ?? null,
        scopeType: change.scopeType ?? null,
        scopeId: change.scopeId ?? null,
      })),
    };
  }

  private async updateStatus(conversationId: UUID, values: Partial<ConversationEntity>): Promise<void> {
    const entries = Object.entries(values);
    if (entries.length === 0) return;
    const assignments = entries.map(([name]) => `"${name}" = ?`).join(', ');
    const params = entries.map(([, value]) =>
      value instanceof Date ? value.toISOString() : typeof value === 'object' && value !== null ? JSON.stringify(value) : value,
    );
    await this.dataSource.query(`UPDATE "conversation_entity" SET ${assignments} WHERE "id" = ?`, [...params, conversationId]);
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
