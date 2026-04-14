import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../services/terminal.service';

@Injectable()
export class DestroyTerminalSessionUseCase {
  constructor(
    private readonly terminalService: TerminalService,
    private readonly logger: PinoLogger,
  ) {}

  execute(sessionId: string): void {
    this.logger.info(`Destroying terminal session ${sessionId}`);
    this.terminalService.destroy(sessionId);
  }
}
