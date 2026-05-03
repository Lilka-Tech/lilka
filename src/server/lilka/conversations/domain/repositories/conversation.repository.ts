import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ConversationMessageContent, ConversationMessageSchema } from '../dtos/conversation.dto';
import { ConversationEntity } from '../entities/conversation.entity';

@Injectable()
export class ConversationRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity)
    private readonly repo: Repository<ConversationEntity>,
  ) {
    this.logger.setContext(ConversationRepository.name);
  }

  async findAll(options?: { projectId?: string }): Promise<ConversationEntity[]> {
    this.logger.info(`input=${JSON.stringify(options ?? {})}`);
    const where = options?.projectId ? { projectId: options.projectId } : {};
    const result = await this.repo.find({
      where,
      order: { pinned: 'DESC', updatedAt: 'DESC' },
    });
    const normalized = result.map((entity) => this.normalize(entity));
    this.logger.info('completed');
    return normalized;
  }

  async findById(id: string): Promise<ConversationEntity | null> {
    this.logger.info(`input=${id}`);
    const result = await this.repo.findOne({ where: { id: id as string } });
    const normalized = result ? this.normalize(result) : null;
    this.logger.info('completed');
    return normalized;
  }

  async create(data: Partial<ConversationEntity>): Promise<ConversationEntity> {
    this.logger.info(`input=${JSON.stringify({ title: data.title, kind: data.kind, surface: data.surface, targetId: data.targetId })}`);
    const entity = this.repo.create({ ...data, messages: data.messages?.map((message) => ConversationMessageSchema.parse(message)) });
    const result = await this.repo.save(entity);
    this.logger.info('completed');
    return this.normalize(result);
  }

  async update(id: string, data: Partial<ConversationEntity>): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    // biome-ignore lint/suspicious/noExplicitAny: TypeORM QueryDeepPartialEntity type mismatch with Partial<Entity>
    await this.repo.update(id as string, data as any);
    this.logger.info('completed');
  }

  async delete(id: string): Promise<void> {
    this.logger.info(`input=${id}`);
    await this.repo.delete(id as string);
    this.logger.info('completed');
  }

  private normalize(entity: ConversationEntity): ConversationEntity {
    entity.messages = (entity.messages ?? []).map((message) => ({
      ...message,
      content: ConversationMessageContent.normalize(message.content),
    }));
    return entity;
  }
}
