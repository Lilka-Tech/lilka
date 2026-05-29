import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TerminalSession } from '../entities/terminal-session.entity';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class ListTerminalSessionsUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    @InjectPinoLogger(ListTerminalSessionsUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  execute(): TerminalSession[] {
    this.logger.debug('Listing terminal sessions');
    return this.terminalSessionService.list();
  }
}
