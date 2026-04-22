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

  /**
   * Atomically increments forkCount if still under maxForks. Returns true
   * when the caller is allowed to proceed, false when the cap is reached.
   */
  async incrementForkCountIfAllowed(id: string): Promise<boolean> {
    this.logger.info(`input=${id}`);
    const share = await this.repo.findOne({ where: { id } });
    if (!share) return false;
    if (share.forkCount >= share.maxForks) {
      this.logger.warn(`forkCount cap reached id=${id} count=${share.forkCount}/${share.maxForks}`);
      return false;
    }
    await this.repo.update(id, { forkCount: share.forkCount + 1 });
    this.logger.info('completed');
    return true;
  }
}
