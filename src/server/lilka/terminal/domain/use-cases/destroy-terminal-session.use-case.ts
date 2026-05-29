import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class DestroyTerminalSessionUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    @InjectPinoLogger(DestroyTerminalSessionUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string): void {
    this.logger.info(`Destroying terminal session ${sessionId}`);
    this.terminalSessionService.destroy(sessionId);
  }
}
