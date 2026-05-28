import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../services/terminal.service';
import type { TerminalSession } from '../types/terminal.types';

@Injectable()
export class GetTerminalSessionUseCase {
  constructor(
    private readonly terminalService: TerminalService,
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string): TerminalSession | undefined {
    this.logger.debug(`Fetching terminal session ${sessionId}`);
    return this.terminalService.get(sessionId);
  }
}
