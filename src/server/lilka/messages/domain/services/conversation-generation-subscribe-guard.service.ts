import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationGenerationRunRepository } from '../repositories/conversation-generation-run.repository';
import { ConversationGenerationRunService } from './conversation-generation-run.service';
import {
  CONVERSATION_GENERATION_LOST_MESSAGE,
  CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
  isConversationGenerationActiveStatus,
} from './conversation-orphan.helper';

export type ConversationGenerationSubscribePrepareResult = {
  continueLive: boolean;
  replay: MessageStreamChunk[];
};

@Injectable()
export class ConversationGenerationSubscribeGuardService {
  constructor(
    @InjectPinoLogger(ConversationGenerationSubscribeGuardService.name)
    private readonly logger: PinoLogger,
    private readonly runRepo: ConversationGenerationRunRepository,
    private readonly runService: ConversationGenerationRunService,
  ) {}

  async prepare(runId: UUID, _fromEventIndex = 0): Promise<ConversationGenerationSubscribePrepareResult> {
    const live = this.runService.getLiveRun(runId);
    if (live) {
      return {
        continueLive: live.isActive,
        replay: [],
      };
    }

    const persisted = await this.runRepo.findById(runId);
    if (!persisted) {
      this.logger.warn(`runId="${runId}" not found for subscription`);
      return {
        continueLive: false,
        replay: [{ type: 'error', error: CONVERSATION_GENERATION_LOST_MESSAGE }],
      };
    }

    if (isConversationGenerationActiveStatus(persisted.status)) {
      this.logger.warn(`runId="${runId}" is active in storage but missing in memory — marking interrupted`);
      const completedAt = new Date().toISOString();
      const error = persisted.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE;
      await this.runRepo.update(runId, { status: 'error', error, completedAt });
      return {
        continueLive: false,
        replay: [{ type: 'error', error }],
      };
    }

    if (persisted.status === 'error') {
      return {
        continueLive: false,
        replay: [{ type: 'error', error: persisted.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE }],
      };
    }

    return { continueLive: false, replay: [] };
  }
}
