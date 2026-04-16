import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../../domain/services/terminal.service';

@Injectable()
export class TerminalLifecycleAdapter implements OnModuleDestroy {
  constructor(
    private readonly logger: PinoLogger,
    private readonly terminalService: TerminalService,
  ) {}

  onModuleDestroy(): void {
    this.logger.info(`input=`);
    try {
      this.terminalService.destroyAll();
      this.logger.info(`completed`);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
    }
  }
}
