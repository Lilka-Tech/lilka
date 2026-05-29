import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TerminalSession } from '../entities/terminal-session.entity';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class SubscribeTerminalSessionsUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    @InjectPinoLogger(SubscribeTerminalSessionsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async *execute(signal?: AbortSignal): AsyncGenerator<TerminalSession[]> {
    this.logger.info('Subscribing to terminal sessions');
    yield* this.terminalSessionService.subscribeSessions(signal);
  }
}
