import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { mergeHookContexts } from '@/server/shared/helpers/hook-command-output.helper';
import type { LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';
import { BehaviorHookService } from './behavior-hook.service';
import { HookCommandExecutorService } from './hook-command-executor.service';

@Injectable()
export class SessionContextService {
  constructor(
    @InjectPinoLogger(SessionContextService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
    @Optional() private readonly behaviorHooks?: BehaviorHookService,
    @Optional() private readonly commandExecutor?: HookCommandExecutorService,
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
      select: { sessionContext: true, sessionContextCwd: true },
    });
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
    if (!this.behaviorHooks || !this.commandExecutor) return null;
    const bindings = await this.behaviorHooks.findEnabled(input.projectId, 'session-context', 'SessionStart');
    if (!bindings.length) return null;

    const chunks: string[] = [];
    for (const binding of bindings) {
      for (const handler of binding.handlers) {
        if (handler.type !== 'command') continue;
        try {
          const result = await this.commandExecutor.executeWithOutput(binding, handler, input.payload);
          if (result.stdout.trim()) chunks.push(result.stdout.trim());
        } catch (error) {
          this.logger.warn(
            { bindingId: binding.id, error: error instanceof Error ? error.message : String(error) },
            'Session context hook failed; continuing without this chunk',
          );
        }
      }
    }

    const merged = mergeHookContexts(chunks);
    const cwd = input.payload.cwd?.trim() ?? null;
    await this.conversations.update(input.conversationId, { sessionContext: merged || null, sessionContextCwd: cwd });
    return merged || null;
  }

  async clear(conversationId: string): Promise<void> {
    await this.clearForConversation(conversationId);
  }

  async clearForConversation(conversationId: string): Promise<void> {
    await this.conversations.update(conversationId, { sessionContext: null, sessionContextCwd: null });
  }
}
