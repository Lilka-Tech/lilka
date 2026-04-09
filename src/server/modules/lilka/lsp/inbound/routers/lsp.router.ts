import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { LspManagerService } from '../../domain/services/lsp-manager.service';
import {
  LspDestroyInput,
  LspMessageOutput,
  LspSendInput,
  LspSessionOutput,
  LspSubscribeInput,
  StartLspSessionInput,
} from '../dtos/lsp.dtos';

@Router()
export class LspRouter {
  constructor(private readonly lspManagerService: LspManagerService) {}

  @Query({ output: z.array(LspSessionOutput) })
  listSessions() {
    return this.lspManagerService.list();
  }

  @Mutation({ input: StartLspSessionInput, output: LspSessionOutput })
  async startSession(@Input() data: { rootPath: string; languageId?: string }) {
    return this.lspManagerService.start(data);
  }

  @Mutation({ input: LspSendInput })
  send(@Input() data: { sessionId: string; message: unknown }) {
    this.lspManagerService.send(data.sessionId, data.message);
  }

  @Mutation({ input: LspDestroyInput })
  destroySession(@Input() sessionId: string) {
    this.lspManagerService.destroy(sessionId);
  }

  @Subscription({ input: LspSubscribeInput, output: LspMessageOutput })
  async *subscribe(@Input() sessionId: string) {
    const buffer: Array<{ sessionId: string; payload: unknown }> = [];
    let resolve: (() => void) | null = null;

    this.lspManagerService.onMessage(sessionId, (message) => {
      buffer.push(message);
      resolve?.();
    });

    while (this.lspManagerService.get(sessionId)) {
      if (buffer.length === 0) {
        await new Promise<void>((r) => {
          resolve = r;
        });
      }
      while (buffer.length > 0) {
        yield buffer.shift()!;
      }
    }
  }
}
