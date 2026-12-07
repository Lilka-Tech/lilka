import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import type { Result } from '@/server/shared/types/result-helper.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationResumeContract } from '../../domain/contracts/conversation-resume.contract';

@Injectable()
export class ConversationResumeAdapter implements ConversationResumeContract {
  constructor(
    @InjectPinoLogger(ConversationResumeAdapter.name)
    private readonly logger: PinoLogger,
    private readonly moduleRef: ModuleRef,
  ) {}

  async start(input: {
    conversationId: string;
    agentId: string;
    userPrompt: string;
    lifecycleTrigger?: 'manual' | 'schedule' | 'goal';
  }): Promise<Result<{ runId: string }>> {
    this.logger.info(
      { conversationId: input.conversationId, agentId: input.agentId, promptLength: input.userPrompt.length },
      'Resuming conversation from cron trigger',
    );
    try {
      const snapshot = await this.conversationGenerationRunService().start({
        conversationId: input.conversationId as UUID,
        agentId: input.agentId as UUID,
        userPrompt: input.userPrompt,
        lifecycleTrigger: input.lifecycleTrigger ?? 'schedule',
      });
      return [{ runId: snapshot.runId }, null];
    } catch (error) {
      const resumeError = error instanceof Error ? error : new Error(String(error));
      this.logger.error({ conversationId: input.conversationId, error: resumeError.message }, 'Failed to resume conversation');
      return [null, resumeError];
    }
  }

  async queryActive(conversationId: string): Promise<{ runId: string; status: 'pending' | 'running' | 'waiting_input' } | null> {
    try {
      const active = await this.conversationGenerationRunService().queryActiveByConversationId(conversationId as never);
      if (!active) return null;
      if (active.status !== 'pending' && active.status !== 'running' && active.status !== 'waiting_input') return null;
      return { runId: active.runId, status: active.status };
    } catch (error) {
      this.logger.error({ conversationId, error: error instanceof Error ? error.message : String(error) }, 'Failed to query active conversation run');
      return null;
    }
  }

  private conversationGenerationRunService(): ConversationGenerationRunService {
    return this.moduleRef.get(ConversationGenerationRunService, { strict: false });
  }
}
