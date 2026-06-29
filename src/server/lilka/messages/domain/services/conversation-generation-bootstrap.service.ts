import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ConversationGenerationRunRepository } from '../repositories/conversation-generation-run.repository';
import { CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE } from './conversation-orphan.helper';

@Injectable()
export class ConversationGenerationBootstrapService implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(ConversationGenerationBootstrapService.name)
    private readonly logger: PinoLogger,
    private readonly runRepo: ConversationGenerationRunRepository,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.logger.info('rescuing orphaned conversation generation runs');

    const orphaned = await this.runRepo.findByStatuses(['pending', 'running']);
    for (const run of orphaned) {
      try {
        const completedAt = new Date().toISOString();
        await this.runRepo.update(run.id, {
          status: 'error',
          error: run.error ?? CONVERSATION_INTERRUPTED_BY_RESTART_MESSAGE,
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
