import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ConversationShareEntity } from '../entities/conversation-share.entity';
import { ConversationShareRepository } from '../repositories/conversation-share.repository';
import { hashToken } from './create-share-link.use-case';

@Injectable()
export class ResolveShareLinkUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly shareRepo: ConversationShareRepository,
  ) {}

  async execute(token: string): Promise<ConversationShareEntity> {
    this.logger.info('input=<token>');
    const share = await this.shareRepo.findByTokenHash(hashToken(token));
    if (!share) throw new NotFoundException('Share link inválido ou expirado.');
    if (share.revokedAt) throw new NotFoundException('Share link revogado (a conversa foi editada).');
    if (share.expiresAt.getTime() < Date.now()) throw new NotFoundException('Share link expirado.');
    this.logger.info('completed');
    return share;
  }
}
