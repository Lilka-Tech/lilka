import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ResolveShareLinkUseCase } from './resolve-share-link.use-case';

/**
 * Creates a new conversation seeded with the shared snapshot so the viewer
 * can continue as if they had started it. Keeps the original intact.
 */
@Injectable()
export class ForkFromShareUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepo: ConversationRepository,
    private readonly resolveShareLinkUseCase: ResolveShareLinkUseCase,
  ) {}

  async execute(token: string): Promise<{ id: string }> {
    this.logger.info('input=<token>');
    const share = await this.resolveShareLinkUseCase.execute(token);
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
