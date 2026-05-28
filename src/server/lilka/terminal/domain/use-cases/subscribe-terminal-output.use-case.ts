import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { TerminalService } from '../services/terminal.service';
import type { TerminalOutput } from '../types/terminal.types';

@Injectable()
export class SubscribeTerminalOutputUseCase {
  constructor(
    private readonly terminalService: TerminalService,
    private readonly logger: PinoLogger,
  ) {}

  async *execute(sessionId: string): AsyncGenerator<TerminalOutput> {
    this.logger.info(`Subscribing to terminal session ${sessionId} output`);

    const buffer: string[] = [];
    let resolve: (() => void) | null = null;

    const callback = (data: string) => {
      buffer.push(data);
      resolve?.();
    };

    this.terminalService.onData(sessionId, callback, { replay: true });

    try {
      while (this.terminalService.get(sessionId)) {
        if (buffer.length === 0) {
          await new Promise<void>((r) => {
            resolve = r;
          });
        }
        while (buffer.length > 0) {
          const data = buffer.shift();
          if (data !== undefined) yield { sessionId, data };
        }
      }
    } finally {
      this.terminalService.offData(sessionId, callback);
    }
  }
}
