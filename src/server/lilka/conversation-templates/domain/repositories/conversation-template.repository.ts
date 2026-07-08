import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationTemplateEntity } from '../entities/conversation-template.entity';

@Injectable()
export class ConversationTemplateRepository {
  constructor(
    @InjectRepository(ConversationTemplateEntity)
    private readonly repository: Repository<ConversationTemplateEntity>,
    @InjectPinoLogger(ConversationTemplateRepository.name)
    private readonly logger: PinoLogger,
  ) {}

  async create(data: {
    projectId: string;
    name: string;
    description?: string | null;
    agentId?: string | null;
    starterPrompt: string;
  }): Promise<ConversationTemplateEntity> {
    this.logger.info(`Creating conversation template "${data.name}"`);
    return this.repository.save(this.repository.create(data));
  }

  async findByProjectId(projectId: string): Promise<ConversationTemplateEntity[]> {
    return this.repository.find({ where: { projectId }, order: { createdAt: 'DESC' } });
  }

  async findById(id: string): Promise<ConversationTemplateEntity | null> {
    return this.repository.findOne({ where: { id: id as UUID } });
  }

  async update(id: string, data: Partial<Pick<ConversationTemplateEntity, 'name' | 'description' | 'agentId' | 'starterPrompt'>>): Promise<void> {
    await this.repository.update(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.repository.delete(id);
  }
}
