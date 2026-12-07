import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { ConversationGenerationRunRepository } from '../repositories/conversation-generation-run.repository';
import { CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE } from './conversation-orphan.helper';
import { ConversationOrphanPrefixRecoveryService } from './conversation-orphan-prefix-recovery.service';

@Injectable()
export class ConversationGenerationBootstrapService {
  constructor(
    @InjectPinoLogger(ConversationGenerationBootstrapService.name)
    private readonly logger: PinoLogger,
    private readonly runRepo: ConversationGenerationRunRepository,
    @Optional() private readonly prefixRecovery?: ConversationOrphanPrefixRecoveryService,
  ) {}

  async runPostListenBootstrap(): Promise<void> {
    this.logger.info('rescuing orphaned conversation generation runs');
    const orphaned = await this.runRepo.findByStatuses(['pending', 'running']);
    for (const run of orphaned) {
      try {
        await this.prefixRecovery?.recover(run.id);
        const completedAt = new Date().toISOString();
        await this.runRepo.update(run.id, {
          status: 'error',
          error: run.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
          errorCode: 'runtime_restart',
          canResend: true,
          completedAt,
        });
        this.logger.warn(`rescued conversation generation run ${run.id} → error`);
      } catch (err) {
        this.logger.error(`failed to rescue conversation generation run ${run.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.logger.info(`rescue completed (orphaned=${orphaned.length})`);
  }
}
