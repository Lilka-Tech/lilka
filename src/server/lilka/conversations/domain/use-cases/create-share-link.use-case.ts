import { createHash, randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ConversationRepository } from '../repositories/conversation.repository';
import { ConversationShareRepository } from '../repositories/conversation-share.repository';

export interface CreateShareLinkInput {
  conversationId: string;
  ttlDays?: number;
}

export interface CreateShareLinkResult {
  token: string;
  expiresAt: Date;
}

function generateOpaqueToken(): string {
  // 24 random bytes → 32-char base64url — uniform entropy, URL-safe, opaque.
  return randomBytes(24).toString('base64url');
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class CreateShareLinkUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly conversationRepo: ConversationRepository,
    private readonly shareRepo: ConversationShareRepository,
  ) {}

  async execute(input: CreateShareLinkInput): Promise<CreateShareLinkResult> {
    this.logger.info(`input=${JSON.stringify({ conversationId: input.conversationId })}`);
    const conversation = await this.conversationRepo.findById(input.conversationId);
    if (!conversation) throw new NotFoundException(`Conversation ${input.conversationId} not found`);

    // Only one active share per conversation: revoke any older un-revoked ones
    // so stale links don't keep working alongside a fresh share.
    await this.shareRepo.revokeAllForConversation(conversation.id);

    const ttlDays = Math.max(1, Math.min(30, input.ttlDays ?? 7));
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
    const token = generateOpaqueToken();
    const tokenHash = hashToken(token);

    await this.shareRepo.create({
      tokenHash,
      conversationId: conversation.id,
      title: conversation.title,
      kind: conversation.kind,
      targetId: conversation.targetId,
      messagesSnapshot: conversation.messages ?? [],
      expiresAt,
    });

    this.logger.info(`completed expiresAt=${expiresAt.toISOString()}`);
    return { token, expiresAt };
  }
}

export { hashToken };
