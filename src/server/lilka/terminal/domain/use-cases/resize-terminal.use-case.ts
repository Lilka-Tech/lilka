import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../services/terminal.service';
import type { TerminalResize } from '../types/terminal.types';

@Injectable()
export class ResizeTerminalUseCase {
  constructor(
    private readonly terminalService: TerminalService,
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string, size: TerminalResize): void {
    this.logger.info(`Resizing terminal session ${sessionId} to ${size.cols}x${size.rows}`);
    this.terminalService.resize(sessionId, size);
  }
}
