import { Inject } from '@nestjs/common';
import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { TerminalService } from '../../domain/services/terminal.service';
import {
  CreateTerminalInput,
  TerminalDataOutput,
  TerminalDestroyInput,
  TerminalResizeInput,
  TerminalSessionOutput,
  TerminalSubscribeInput,
  TerminalWriteInput,
} from '../../domain/dtos/terminal.dto';

@Router({ alias: 'terminalRouter' })
export class TerminalRouter {
  constructor(@Inject(TerminalService) private readonly terminalService: TerminalService) {}

  @Query({ output: z.array(TerminalSessionOutput) })
  listSessions() {
    return this.terminalService.list();
  }

  @Mutation({ input: CreateTerminalInput, output: TerminalSessionOutput })
  createSession(@Input() data: { cols: number; rows: number; cwd: string }) {
    return this.terminalService.create(data);
  }

  @Mutation({ input: TerminalWriteInput })
  write(@Input() data: { sessionId: string; data: string }) {
    this.terminalService.write(data.sessionId, data.data);
  }

  @Mutation({ input: TerminalResizeInput })
  resize(@Input() data: { sessionId: string; cols: number; rows: number }) {
    this.terminalService.resize(data.sessionId, { cols: data.cols, rows: data.rows });
  }

  @Mutation({ input: TerminalDestroyInput })
  destroySession(@Input() sessionId: string) {
    this.terminalService.destroy(sessionId);
  }

  @Subscription({ input: TerminalSubscribeInput, output: TerminalDataOutput })
  async *subscribe(@Input() sessionId: string) {
    const buffer: string[] = [];
    let resolve: (() => void) | null = null;

    const callback = (data: string) => {
      buffer.push(data);
      resolve?.();
    };

    this.terminalService.onData(sessionId, callback);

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
