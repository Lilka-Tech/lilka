import { ForbiddenException, Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationShareRepository } from '../repositories/conversation-share.repository';
import { ResolveShareLinkUseCase } from './resolve-share-link.use-case';

/**
 * Creates a new conversation seeded with the shared snapshot so the viewer
 * can continue as if they had started it. Keeps the original intact.
 *
 * Rate-limit: each share carries a `maxForks` cap (default 10). Exceeding
 * it throws ForbiddenException — the share stays valid for reading but
 * stops minting new conversations, preventing token-spam via infinite
 * forks.
 */
@Injectable()
export class ForkFromShareUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepo: ConversationRepository,
    private readonly shareRepo: ConversationShareRepository,
    private readonly resolveShareLinkUseCase: ResolveShareLinkUseCase,
  ) {}

  async execute(token: string): Promise<{ id: string }> {
    this.logger.info('input=<token>');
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
