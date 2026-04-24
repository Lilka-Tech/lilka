import { ForbiddenException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationShareRepository } from '../repositories/conversation-share.repository';
import { hashToken } from './create-share-link.use-case';
import { ResolveShareLinkUseCase } from './resolve-share-link.use-case';

@Injectable()
export class ForkFromShareUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepo: ConversationRepository,
    private readonly shareRepo: ConversationShareRepository,
    private readonly resolveShareLinkUseCase: ResolveShareLinkUseCase,
  ) {}

  async execute(token: string, requesterIp = 'local'): Promise<{ id: string }> {
    this.logger.info('input=<token>');
    const rateAllowed = await this.shareRepo.recordForkAttempt(hashToken(token), requesterIp);
    if (!rateAllowed) throw new ForbiddenException('Muitas tentativas de fork para este share.');
    const share = await this.resolveShareLinkUseCase.execute(token);
    const allowed = await this.shareRepo.incrementForkCountIfAllowed(share.id);
    if (!allowed) {
      throw new ForbiddenException('Limite de forks deste share foi atingido.');
    }
    const forked = await this.conversationRepo.create({
      title: `Continuação: ${share.title}`,
      kind: share.kind,
      targetId: share.targetId,
      messages: share.messagesSnapshot,
    });
    this.logger.info(`completed forkedId=${forked.id}`);
    return { id: forked.id };
  }
}
