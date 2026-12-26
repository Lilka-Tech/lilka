import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, type FindOptionsWhere, IsNull, Repository } from 'typeorm';
import { ConversationKind } from '@/server/shared/enums/conversations/conversation-kind.enum';
import { ConversationSurface } from '@/server/shared/enums/conversations/conversation-surface.enum';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationEntity } from '../../domain/entities/conversation.entity';
import { ConversationRepository } from '../../domain/repositories/conversation.repository';
import { updateConversationState } from '../../domain/services/update-conversation-state';

@Injectable()
export class ConversationRepositoryAdapter implements ConversationRepository {
  constructor(
    @InjectRepository(ConversationEntity)
    private readonly repository: Repository<ConversationEntity>,
    @InjectPinoLogger(ConversationRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAll(options?: { limit?: number; offset?: number; includeChildren?: boolean }): Promise<ConversationEntity[]> {
    this.logger.info('Finding all conversations');

    const where: FindOptionsWhere<ConversationEntity> = {};
    // Side chats are hidden from the main list; only reachable through their parent's drawer.
    if (!options?.includeChildren) where.parentConversationId = IsNull();
    const conversations = await this.repository.find({
      where,
      order: { settled: 'ASC', updatedAt: 'DESC', id: 'DESC' },
      take: options?.limit ?? 100,
      skip: options?.offset ?? 0,
    });

    this.logger.info(`Found ${conversations.length} conversations`);

    return conversations.map((conversation) => this.orderByCreationDate(conversation));
  }

  async findAllHome(options?: { limit?: number; offset?: number; includeChildren?: boolean }): Promise<ConversationEntity[]> {
    this.logger.info('Finding Home (project-less) conversations');

    const where: FindOptionsWhere<ConversationEntity> = { projectId: IsNull() };
    if (!options?.includeChildren) where.parentConversationId = IsNull();
    const conversations = await this.repository.find({
      where,
      order: { settled: 'ASC', updatedAt: 'DESC', id: 'DESC' },
      take: options?.limit ?? 100,
      skip: options?.offset ?? 0,
    });

    this.logger.info(`Found ${conversations.length} Home conversations`);

    return conversations.map((conversation) => this.orderByCreationDate(conversation));
  }

  async findAllByProjectId(projectId: UUID, options?: { limit?: number; offset?: number; includeChildren?: boolean }): Promise<ConversationEntity[]> {
    this.logger.info(`Finding conversations for project ${projectId}`);

    const where: FindOptionsWhere<ConversationEntity> = {};
    if (projectId) where.projectId = projectId;
    if (!options?.includeChildren) where.parentConversationId = IsNull();

    const conversations = await this.repository.find({
      where,
      order: { settled: 'ASC', updatedAt: 'DESC', id: 'DESC' },
      take: options?.limit ?? 100,
      skip: options?.offset ?? 0,
    });

    this.logger.info(`Found ${conversations.length} conversations for project ${projectId}`);

    return conversations.map((conversation) => this.orderByCreationDate(conversation));
  }

  async findSideChildren(parentConversationId: UUID): Promise<ConversationEntity[]> {
    this.logger.info(`Finding side chats for parent ${parentConversationId}`);

    const conversations = await this.repository.find({
      where: { parentConversationId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });

    this.logger.info(`Found ${conversations.length} side chats for parent ${parentConversationId}`);

    return conversations.map((conversation) => this.orderByCreationDate(conversation));
  }

  async findConversationMetadataById(id: UUID): Promise<ConversationEntity> {
    const conversation = await this.repository.findOne({ where: { id } });
    if (!conversation) throw new NotFoundException(`Conversation with id ${id} not found`);
    return conversation;
  }

  async findLatestMessageId(id: UUID): Promise<UUID | null> {
    const [row] = await this.repository.manager.query('SELECT id FROM message_entity WHERE conversationId=? ORDER BY createdAt DESC,id DESC LIMIT 1', [id]);
    return (row?.id as UUID | undefined) ?? null;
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

    const createdAt = data.createdAt ?? new Date();
    const updatedAt = data.updatedAt ?? createdAt;
    const conversation = await runSerializedRepositoryWrite(this.repository, () =>
      this.repository.save(
        this.repository.create({
          ...data,
          createdAt,
          updatedAt,
          portableMetadataUpdatedAt: data.portableMetadataUpdatedAt ?? updatedAt,
          portableMetadataDirty: true,
        }),
      ),
    );

    this.logger.info(`Conversation with id ${conversation.id} created`);

    return this.orderByCreationDate(conversation);
  }

  async updateConversation(id: UUID, data: DeepPartial<ConversationEntity>, options: { includeMessages?: boolean } = {}): Promise<ConversationEntity> {
    this.logger.info(`Updating conversation with id ${id}`);

    await this.findConversationMetadataById(id);
    await updateConversationState(this.repository, id, data);

    this.logger.info(`Conversation with id ${id} updated`);

    return options.includeMessages === false ? this.findConversationMetadataById(id) : this.findConversationById(id);
  }

  async deleteConversation(id: UUID, options: { includeMessages?: boolean } = {}): Promise<ConversationEntity> {
    this.logger.info(`Deleting conversation with id ${id}`);

    const conversation = options.includeMessages === false ? await this.findConversationMetadataById(id) : await this.findConversationById(id);
    await runSerializedRepositoryWrite(this.repository, () => this.repository.delete(id));

    this.logger.info(`Conversation with id ${id} deleted`);

    return conversation;
  }

  private orderByCreationDate(entity: ConversationEntity): ConversationEntity {
    entity.messages = entity.messages ?? [];

    entity.messages.sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime() || left.id.localeCompare(right.id));

    return entity;
  }
}
