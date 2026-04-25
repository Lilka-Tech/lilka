import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { TerminalSession } from '../dtos/terminal.dto';
import { TerminalService } from '../services/terminal.service';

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
