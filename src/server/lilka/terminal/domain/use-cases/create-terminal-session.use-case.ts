import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../services/terminal.service';
import type { TerminalSession } from '../types/terminal.types';

@Injectable()
export class CreateTerminalSessionUseCase {
  constructor(
    private readonly terminalService: TerminalService,
    private readonly logger: PinoLogger,
  ) {}

  execute(options: { cols: number; rows: number; cwd: string }): TerminalSession {
    this.logger.info(`Creating terminal session (cols=${options.cols}, rows=${options.rows})`);
    return this.terminalService.create(options);
  }
}
