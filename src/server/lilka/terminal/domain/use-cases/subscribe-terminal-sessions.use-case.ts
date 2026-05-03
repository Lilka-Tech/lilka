import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { TerminalSession } from '../dtos/terminal.dto';
import { TerminalService } from '../services/terminal.service';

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
