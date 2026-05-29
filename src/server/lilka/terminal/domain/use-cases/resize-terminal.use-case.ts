import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TerminalResize } from '../entities/terminal-session.entity';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class ResizeTerminalUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    @InjectPinoLogger(ResizeTerminalUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string, size: TerminalResize): void {
    this.logger.info(`Resizing terminal session ${sessionId} to ${size.cols}x${size.rows}`);
    this.terminalSessionService.resize(sessionId, size);
  }
}
