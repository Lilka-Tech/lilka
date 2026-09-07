import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationCompactionEntity } from '../../domain/entities/conversation-compaction.entity';
import { ConversationCompactionRepository } from '../../domain/repositories/conversation-compaction.repository';

@Injectable()
export class ConversationCompactionRepositoryAdapter implements ConversationCompactionRepository {
  constructor(
    @InjectRepository(ConversationCompactionEntity)
    private readonly repository: Repository<ConversationCompactionEntity>,
    @InjectPinoLogger(ConversationCompactionRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findActiveByConversationId(conversationId: UUID): Promise<ConversationCompactionEntity | null> {
    this.logger.info(`Finding active compaction for conversation ${conversationId}`);
    const compaction = await this.repository.findOne({
      where: { conversationId, active: true },
      order: { updatedAt: 'DESC' },
    });
    this.logger.info(`Found active compaction for conversation ${conversationId}: ${Boolean(compaction)}`);
    return compaction;
  }

  async upsertActive(data: DeepPartial<ConversationCompactionEntity> & { conversationId: UUID; summary: string }): Promise<ConversationCompactionEntity> {
    this.logger.info(`Upserting active compaction for conversation ${data.conversationId}`);
    const current = await this.findActiveByConversationId(data.conversationId);
    const payload = {
      ...data,
      active: true,
      conversation: { id: data.conversationId },
    };

    const compaction = current
      ? await runSerializedRepositoryWrite(this.repository, () => this.repository.save({ ...current, ...payload }))
      : await runSerializedRepositoryWrite(this.repository, () => this.repository.save(this.repository.create(payload)));
    this.logger.info(`Upserted active compaction ${compaction.id} for conversation ${data.conversationId}`);
    return compaction;
  }
}
