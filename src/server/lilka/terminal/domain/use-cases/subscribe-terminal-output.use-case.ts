import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { TerminalOutput } from '../entities/terminal-session.entity';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class SubscribeTerminalOutputUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    @InjectPinoLogger(SubscribeTerminalOutputUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async *execute(sessionId: string, signal?: AbortSignal): AsyncGenerator<TerminalOutput> {
    this.logger.info(`Subscribing to terminal session ${sessionId} output`);
    yield* this.terminalSessionService.subscribeOutput(sessionId, signal, { replay: true });
  }
}
