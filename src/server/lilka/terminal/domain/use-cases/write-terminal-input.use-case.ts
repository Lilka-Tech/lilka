import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class WriteTerminalInputUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    @InjectPinoLogger(WriteTerminalInputUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string, data: string): void {
    this.logger.debug(`Writing ${data.length} bytes to terminal session ${sessionId}`);
    this.terminalSessionService.write(sessionId, data);
  }
}
