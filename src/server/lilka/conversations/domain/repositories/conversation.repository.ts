import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { type DeepPartial, type QueryDeepPartialEntity, Repository } from 'typeorm';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { MessageRole } from '@/server/shared/enums/conversations/message-role.enum';
import { ConversationEntity } from '../entities/conversation.entity';
import { UUID } from 'node:crypto';

@Injectable()
export class ConversationRepository {
  constructor(
    @InjectRepository(ConversationEntity)
    private readonly repository: Repository<ConversationEntity>,
    private readonly logger: PinoLogger,
  ) {}

  async findAll(): Promise<ConversationEntity[]> {
    this.logger.info('Finding all conversations');

    const conversations = await this.repository.find({
      order: { updatedAt: 'DESC' },
    });

    this.logger.info(`Found ${conversations.length} conversations`);

    return conversations.map((conversation) => this.orderByCreationDate(conversation));
  }

  async findAllByProjectId(projectId: UUID): Promise<ConversationEntity[]> {
    this.logger.info(`Finding conversations for project ${projectId}`);

    const conversations = await this.repository.find({
      where: { projectId },
      order: { updatedAt: 'DESC' },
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

  async appendConversationMessage(conversationId: UUID, input: string, output: string): Promise<ConversationEntity> {
    this.logger.info(`Appending message to conversation ${conversationId}`);

    const conversation = await this.findConversationById(conversationId);

    const message = new MessageEntity();

    message.role = MessageRole.ASSISTANT;
    message.content = output;
    message.input = input;
    message.output = output;
    message.conversation = { id: conversationId } as MessageEntity['conversation'];

    conversation.messages = [...(conversation.messages ?? []), message];

    await this.repository.save(conversation);

    this.logger.info(`Message appended to conversation ${conversationId}`);

    return await this.findConversationById(conversationId);
  }

  private orderByCreationDate(entity: ConversationEntity): ConversationEntity {
    entity.messages = entity.messages ?? [];

    entity.messages.sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());

    return entity;
  }
}
