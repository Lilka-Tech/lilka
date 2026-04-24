import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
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

  async findAll(): Promise<ConversationEntity[]> {
    this.logger.info('input={}');
    const result = await this.repo.find({
      order: { pinned: 'DESC', updatedAt: 'DESC' },
    });
    this.logger.info('completed');
    return result;
  }

  async findById(id: string): Promise<ConversationEntity | null> {
    this.logger.info(`input=${id}`);
    const result = await this.repo.findOne({ where: { id: id as string } });
    this.logger.info('completed');
    return result;
  }

  async create(data: Partial<ConversationEntity>): Promise<ConversationEntity> {
    this.logger.info(`input=${JSON.stringify({ title: data.title, kind: data.kind, surface: data.surface, targetId: data.targetId })}`);
    const entity = this.repo.create(data);
    const result = await this.repo.save(entity);
    this.logger.info('completed');
    return result;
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
}
