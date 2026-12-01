import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ExecutionJournalService } from './execution-journal.service';

/**
 * Closes journal lifecycles left open by a crash or forced shutdown. This is
 * operational recovery, not a schema/data migration.
 */
@Injectable()
export class ExecutionJournalRecoveryService {
  constructor(
    private readonly journal: ExecutionJournalService,
    @InjectPinoLogger(ExecutionJournalRecoveryService.name) private readonly logger: PinoLogger,
  ) {}

  async runPostListenBootstrap(): Promise<void> {
    const recovered = await this.journal.recoverOpenLifecycles(new Date(Date.now() - 5 * 60_000));
    if (recovered) this.logger.warn(`Recovered ${recovered} stale execution model calls`);
  }
}
