import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { updateConversationState } from '@/server/lilka/conversations/domain/services/update-conversation-state';
import type { LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';
import { AgentsMdReaderService } from './agents-md-reader.service';
import { BehaviorHookService } from './behavior-hook.service';

@Injectable()
export class SessionContextService {
  constructor(
    @InjectPinoLogger(SessionContextService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
    @Optional() private readonly behaviorHooks?: BehaviorHookService,
    @Optional() private readonly agentsMd?: AgentsMdReaderService,
  ) {}

  async resolveForConversation(input: {
    projectId: string;
    conversationId: string;
    payload: LifecycleHookPayload;
    isFirstMessage: boolean;
  }): Promise<string | null> {
    const cwd = input.payload.cwd?.trim() ?? null;
    const existing = await this.conversations.findOne({
      where: { id: input.conversationId as never },
      select: { sessionContext: true, sessionContextCwd: true, parentConversationId: true },
    });
    // Side chats carry parent context injected at creation time. Never re-resolve
    // or overwrite it from AGENTS.md/session-context hooks; return it verbatim.
    if (existing?.parentConversationId) {
      return existing.sessionContext?.trim() ?? null;
    }
    const cached = existing?.sessionContext?.trim();
    const cwdMatches = !cwd || !existing?.sessionContextCwd || existing.sessionContextCwd === cwd;
    if (!input.isFirstMessage && cached && cwdMatches) {
      return cached;
    }
    return this.resolveAndPersist(input);
  }

  async resolveAndPersist(input: {
    projectId: string;
    conversationId: string;
    payload: LifecycleHookPayload;
    isFirstMessage?: boolean;
  }): Promise<string | null> {
    if (!this.behaviorHooks || !this.agentsMd) return null;
    const bindings = await this.behaviorHooks.findEnabled(input.projectId, 'session-context', 'SessionStart');
    if (!bindings.length) return null;

    let merged = '';
    try {
      merged = (await this.agentsMd.read(input.payload)).trim();
    } catch (error) {
      this.logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'Failed to read portable agents.md for session context');
    }
    const cwd = input.payload.cwd?.trim() ?? null;
    await updateConversationState(this.conversations, input.conversationId, { sessionContext: merged || null, sessionContextCwd: cwd });
    return merged || null;
  }

  async clear(conversationId: string): Promise<void> {
    await this.clearForConversation(conversationId);
  }

  async clearForConversation(conversationId: string): Promise<void> {
    await updateConversationState(this.conversations, conversationId, { sessionContext: null, sessionContextCwd: null });
  }
}
