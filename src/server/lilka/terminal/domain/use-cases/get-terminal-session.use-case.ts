import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TerminalSession } from '../entities/terminal-session.entity';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class GetTerminalSessionUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    @InjectPinoLogger(GetTerminalSessionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string): TerminalSession | undefined {
    this.logger.debug(`Fetching terminal session ${sessionId}`);
    return this.terminalSessionService.get(sessionId);
  }
}
