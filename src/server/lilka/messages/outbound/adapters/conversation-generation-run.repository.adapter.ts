import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { In, Repository } from 'typeorm';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationGenerationRunEntity } from '../../domain/entities/conversation-generation-run.entity';
import { ConversationGenerationRunRepository, type ConversationGenerationRunUpsert } from '../../domain/repositories/conversation-generation-run.repository';
import type { ConversationGenerationStatus } from '../../domain/services/conversation-generation-run.service';

@Injectable()
export class ConversationGenerationRunRepositoryAdapter implements ConversationGenerationRunRepository {
  constructor(
    @InjectRepository(ConversationGenerationRunEntity)
    private readonly repository: Repository<ConversationGenerationRunEntity>,
    @InjectPinoLogger(ConversationGenerationRunRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findById(id: UUID): Promise<ConversationGenerationRunEntity | null> {
    return this.repository.findOne({ where: { id } });
  }

  async claimClosedCheckpoint(id: UUID, expectedVersion: number, checkpoint: Record<string, unknown>): Promise<boolean> {
    const result = await runSerializedRepositoryWrite(this.repository, () =>
      this.repository
        .createQueryBuilder()
        .update(ConversationGenerationRunEntity)
        .set({ status: 'running', checkpointVersion: expectedVersion + 1, waitingRequestId: null, closedCheckpoint: () => ':checkpoint' })
        .setParameter('checkpoint', JSON.stringify(checkpoint))
        .where('id = :id AND status = :status AND checkpointVersion = :expectedVersion', { id, status: 'waiting_input', expectedVersion })
        .execute(),
    );
    return result.affected === 1;
  }

  async findActiveByConversationId(conversationId: UUID): Promise<ConversationGenerationRunEntity | null> {
    return this.repository.findOne({
      where: { conversationId, status: In(['pending', 'running', 'waiting_input'] satisfies ConversationGenerationStatus[]) },
      order: { startedAt: 'DESC' },
    });
  }

  async findLatestByConversationId(conversationId: UUID): Promise<ConversationGenerationRunEntity | null> {
    return this.repository.findOne({ where: { conversationId }, order: { startedAt: 'DESC' } });
  }

  async findByStatuses(statuses: ConversationGenerationStatus[]): Promise<ConversationGenerationRunEntity[]> {
    if (statuses.length === 0) return [];
    return this.repository.find({ where: { status: In(statuses) } });
  }

  async findRecentByAgentId(agentId: UUID, options: { projectId?: UUID; limit?: number } = {}): Promise<ConversationGenerationRunEntity[]> {
    const query = this.repository
      .createQueryBuilder('run')
      .leftJoinAndSelect('run.conversation', 'conversation')
      .where('run.agentId = :agentId', { agentId })
      .orderBy('run.startedAt', 'DESC')
      .take(options.limit ?? 50);

    if (options.projectId) query.andWhere('conversation.projectId = :projectId', { projectId: options.projectId });
    return query.getMany();
  }

  async upsert(data: ConversationGenerationRunUpsert): Promise<ConversationGenerationRunEntity> {
    this.logger.debug(`input=runId="${data.id}", status="${data.status}"`);
    const existing = await this.findById(data.id);
    const payload = {
      ...data,
      ...(data.conversationId ? { conversation: { id: data.conversationId } } : {}),
    };
    const saved = existing
      ? await runSerializedRepositoryWrite(this.repository, () => this.repository.save({ ...existing, ...payload }))
      : await runSerializedRepositoryWrite(this.repository, () => this.repository.save(this.repository.create(payload)));
    this.logger.debug('completed');
    return saved;
  }

  async update(
    id: UUID,
    data: Partial<
      Pick<
        ConversationGenerationRunUpsert,
        | 'conversationId'
        | 'status'
        | 'completedAt'
        | 'error'
        | 'errorCode'
        | 'canResend'
        | 'interruptedBackend'
        | 'interruptionTimeoutMs'
        | 'executorKind'
        | 'effectivePolicyHash'
        | 'capabilitySetHash'
        | 'policySnapshotVersion'
        | 'checkpointVersion'
        | 'waitingRequestId'
        | 'checkpointId'
        | 'stepCount'
        | 'effectCount'
        | 'closedCheckpoint'
        | 'closedTrace'
      >
    >,
  ): Promise<ConversationGenerationRunEntity | null> {
    this.logger.debug(`input=runId="${id}", fields=${JSON.stringify(Object.keys(data))}`);
    const existing = await this.findById(id);
    if (!existing) {
      this.logger.info('completed found=false');
      return null;
    }
    const saved = await runSerializedRepositoryWrite(this.repository, () =>
      this.repository.save({
        ...existing,
        ...data,
        ...(data.conversationId ? { conversation: { id: data.conversationId } } : {}),
      }),
    );
    this.logger.debug('completed');
    return saved;
  }
}
