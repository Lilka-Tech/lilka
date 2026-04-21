import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { IsNull, Repository } from 'typeorm';
import { ConversationShareEntity } from '../entities/conversation-share.entity';
import type { ConversationMessage } from '../types/conversation.type';

export interface CreateShareData {
  tokenHash: string;
  conversationId: string;
  title: string;
  kind: 'agent' | 'agency';
  targetId: string;
  messagesSnapshot: ConversationMessage[];
  expiresAt: Date;
}

@Injectable()
export class ConversationShareRepository {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationShareEntity)
    private readonly repo: Repository<ConversationShareEntity>,
  ) {}

  async create(data: CreateShareData): Promise<ConversationShareEntity> {
    this.logger.info(`input=${JSON.stringify({ conversationId: data.conversationId })}`);
    const entity = this.repo.create(data);
    const saved = await this.repo.save(entity);
    this.logger.info('completed');
    return saved;
  }

  async findByTokenHash(tokenHash: string): Promise<ConversationShareEntity | null> {
    this.logger.info(`input=${tokenHash.slice(0, 8)}`);
    const result = await this.repo.findOne({ where: { tokenHash } });
    this.logger.info('completed');
    return result;
  }

  async revokeAllForConversation(conversationId: string): Promise<void> {
    this.logger.info(`input=${conversationId}`);
    await this.repo.update({ conversationId, revokedAt: IsNull() }, { revokedAt: new Date() });
    this.logger.info('completed');
  }
}
