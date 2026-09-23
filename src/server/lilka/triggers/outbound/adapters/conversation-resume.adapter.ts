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
    lifecycleTrigger?: 'manual' | 'schedule';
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

  private conversationGenerationRunService(): ConversationGenerationRunService {
    return this.moduleRef.get(ConversationGenerationRunService, { strict: false });
  }
}
