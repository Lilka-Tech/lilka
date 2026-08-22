import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TerminalSessionService } from '../../domain/services/terminal-session.service';

@Injectable()
export class TerminalLifecycleAdapter implements OnModuleDestroy {
  constructor(
    @InjectPinoLogger(TerminalLifecycleAdapter.name)
    private readonly logger: PinoLogger,
    private readonly terminalSessionService: TerminalSessionService,
  ) {}

  onModuleDestroy(): void {
    this.logger.debug(`input=`);
    try {
      this.terminalSessionService.destroyAll();
      this.logger.debug(`completed`);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
    }
  }
}
