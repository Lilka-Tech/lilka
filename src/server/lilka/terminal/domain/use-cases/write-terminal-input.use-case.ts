import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../services/terminal.service';

@Injectable()
export class WriteTerminalInputUseCase {
  constructor(
    private readonly terminalService: TerminalService,
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string, data: string): void {
    this.logger.debug(`Writing ${data.length} bytes to terminal session ${sessionId}`);
    this.terminalService.write(sessionId, data);
  }
}
