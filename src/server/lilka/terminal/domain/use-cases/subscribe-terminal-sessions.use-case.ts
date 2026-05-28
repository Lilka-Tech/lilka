import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../services/terminal.service';
import type { TerminalSession } from '../types/terminal.types';

@Injectable()
export class SubscribeTerminalSessionsUseCase {
  constructor(
    private readonly terminalService: TerminalService,
    private readonly logger: PinoLogger,
  ) {}

  async *execute(): AsyncGenerator<TerminalSession[]> {
    this.logger.info('Subscribing to terminal sessions');
    yield* this.terminalService.subscribeSessions();
  }
}
