import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { DestroyLspSessionUseCase } from '../../domain/use-cases/destroy-lsp-session.use-case';
import { ListLspSessionsUseCase } from '../../domain/use-cases/list-lsp-sessions.use-case';
import { SendLspMessageUseCase } from '../../domain/use-cases/send-lsp-message.use-case';
import { StartLspSessionUseCase } from '../../domain/use-cases/start-lsp-session.use-case';
import { SubscribeLspMessagesUseCase } from '../../domain/use-cases/subscribe-lsp-messages.use-case';
import { LspMessageOutput, LspSendInput, LspSessionOutput, StartLspSessionInput } from '../dtos/lsp.dtos';
import { LspFormatter } from '../formatters/lsp.formatter';

export const LspDestroyInput = z.object({ sessionId: z.string() });

export const LspSubscribeInput = z.object({ sessionId: z.string() });

@Router()
export class LspRouter {
  constructor(
    private readonly startLspSessionUseCase: StartLspSessionUseCase,
    private readonly sendLspMessageUseCase: SendLspMessageUseCase,
    private readonly subscribeLspMessagesUseCase: SubscribeLspMessagesUseCase,
    private readonly destroyLspSessionUseCase: DestroyLspSessionUseCase,
    private readonly listLspSessionsUseCase: ListLspSessionsUseCase,
    private readonly lspFormatter: LspFormatter,
  ) {}

  @Query({ output: z.array(LspSessionOutput) })
  listSessions() {
    const sessions = this.listLspSessionsUseCase.execute();
    return this.lspFormatter.toSessionListResponse(sessions);
  }

  @Mutation({ input: StartLspSessionInput, output: LspSessionOutput })
  async startSession(@Input() data: { rootPath: string; languageId?: string }) {
    const session = await this.startLspSessionUseCase.execute(data);
    return this.lspFormatter.toSessionResponse(session);
  }

  @Mutation({ input: LspSendInput })
  send(@Input() data: { sessionId: string; message: unknown }) {
    this.sendLspMessageUseCase.execute(data);
  }

  @Mutation({ input: LspDestroyInput, output: z.object({ success: z.boolean() }) })
  async destroySession(@Input() data: { sessionId: string }) {
    this.destroyLspSessionUseCase.execute(data.sessionId);
    return { success: true };
  }

  @Subscription({ input: LspSubscribeInput, output: LspMessageOutput })
  async *subscribe(@Input() data: { sessionId: string }) {
    yield* this.subscribeLspMessagesUseCase.execute(data.sessionId);
  }
}
