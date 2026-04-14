import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../services/terminal.service';
import type { TerminalSession } from '../types/terminal.types';

@Injectable()
export class ListTerminalSessionsUseCase {
  constructor(
    private readonly terminalService: TerminalService,
    private readonly logger: PinoLogger,
  ) {}

  execute(): TerminalSession[] {
    this.logger.debug('Listing terminal sessions');
    return this.terminalService.list();
  }
}
