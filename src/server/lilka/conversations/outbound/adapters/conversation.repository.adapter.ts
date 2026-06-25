import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, type FindOptionsWhere, type QueryDeepPartialEntity, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../../domain/entities/conversation.entity';
import { ConversationRepository } from '../../domain/repositories/conversation.repository';

@Injectable()
export class ConversationRepositoryAdapter implements ConversationRepository {
  constructor(
    @InjectRepository(ConversationEntity)
    private readonly repository: Repository<ConversationEntity>,
    @InjectPinoLogger(ConversationRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAll(options?: { limit?: number; offset?: number }): Promise<ConversationEntity[]> {
    this.logger.info('Finding all conversations');

    const where: FindOptionsWhere<ConversationEntity> = {};
    const conversations = await this.repository.find({
      where,
      order: { updatedAt: 'DESC' },
      take: options?.limit ?? 100,
      skip: options?.offset ?? 0,
    });

    this.logger.info(`Found ${conversations.length} conversations`);

    return conversations.map((conversation) => this.orderByCreationDate(conversation));
  }

  async findAllByProjectId(projectId: UUID, options?: { limit?: number; offset?: number }): Promise<ConversationEntity[]> {
    this.logger.info(`Finding conversations for project ${projectId}`);

    const where: FindOptionsWhere<ConversationEntity> = {};
    if (projectId) where.projectId = projectId;

    const conversations = await this.repository.find({
      where,
      order: { updatedAt: 'DESC' },
      take: options?.limit ?? 100,
      skip: options?.offset ?? 0,
    });

    this.logger.info(`Found ${conversations.length} conversations for project ${projectId}`);

    return conversations.map((conversation) => this.orderByCreationDate(conversation));
  }

  async findConversationById(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`Finding conversation with id ${id}`);

    const conversation = await this.repository.findOne({
      where: { id },
      relations: ['messages'],
    });

    if (!conversation) {
      this.logger.warn(`Conversation with id ${id} not found`);
      throw new NotFoundException(`Conversation with id ${id} not found`);
    }

    this.logger.info(`Conversation with id ${id} found`);

    return this.orderByCreationDate(conversation);
  }

  async createConversation(data: DeepPartial<ConversationEntity>): Promise<ConversationEntity> {
    this.logger.info(`Creating conversation with title ${data.title}`);

    const conversation = await this.repository.save(this.repository.create(data));

    this.logger.info(`Conversation with id ${conversation.id} created`);

    return this.orderByCreationDate(conversation);
  }

  async updateConversation(id: UUID, data: DeepPartial<ConversationEntity>): Promise<ConversationEntity> {
    this.logger.info(`Updating conversation with id ${id}`);

    await this.findConversationById(id);
    await this.repository.update(id, data as QueryDeepPartialEntity<ConversationEntity>);

    this.logger.info(`Conversation with id ${id} updated`);

    return await this.findConversationById(id);
  }

  async deleteConversation(id: UUID): Promise<ConversationEntity> {
    this.logger.info(`Deleting conversation with id ${id}`);

    const conversation = await this.findConversationById(id);
    await this.repository.delete(id);

    this.logger.info(`Conversation with id ${id} deleted`);

    return conversation;
  }

  private orderByCreationDate(entity: ConversationEntity): ConversationEntity {
    entity.messages = entity.messages ?? [];

    entity.messages.sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());

    return entity;
  }
}
