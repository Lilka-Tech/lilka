import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { GenerationInterruptionCode, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationGenerationRunRepository } from '../repositories/conversation-generation-run.repository';
import { ConversationGenerationRunService } from './conversation-generation-run.service';
import {
  CONVERSATION_GENERATION_LOST_MESSAGE,
  CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
  isConversationGenerationActiveStatus,
} from './conversation-orphan.helper';
import { ConversationOrphanPrefixRecoveryService } from './conversation-orphan-prefix-recovery.service';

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
    @Optional() private readonly prefixRecovery?: ConversationOrphanPrefixRecoveryService,
  ) {}

  async prepare(runId: UUID, _fromEventIndex = 0): Promise<ConversationGenerationSubscribePrepareResult> {
    const live = this.runService.getLiveRun(runId);
    if (live) {
      return {
        // A settled run can retain unseen terminal chunks. Let subscribe drain
        // its bounded replay window before checking active status.
        continueLive: true,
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
      await this.prefixRecovery?.recover(runId);
      const completedAt = new Date().toISOString();
      const error = persisted.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE;
      await this.runRepo.update(runId, { status: 'error', error, errorCode: 'runtime_restart', canResend: true, completedAt });
      return {
        continueLive: false,
        replay: [
          { type: 'generation-interrupted', code: 'runtime_restart', message: error, canResend: true },
          { type: 'error', error },
        ],
      };
    }

    if (persisted.status === 'error') {
      if (persisted.errorCode === 'runtime_restart') await this.prefixRecovery?.recover(runId);
      return {
        continueLive: false,
        replay: [
          {
            type: 'generation-interrupted',
            code: (persisted.errorCode as GenerationInterruptionCode) ?? 'runtime_restart',
            message: persisted.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
            canResend: persisted.canResend,
            interruptedBackend: persisted.interruptedBackend ?? undefined,
          },
          { type: 'error', error: persisted.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE },
        ],
      };
    }

    return { continueLive: false, replay: [] };
  }
}
