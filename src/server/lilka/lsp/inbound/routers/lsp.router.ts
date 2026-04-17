import { Input, Mutation, Query, Router, Subscription } from 'nestjs-trpc';
import { z } from 'zod';
import { DestroyLspSessionUseCase } from '../../domain/use-cases/destroy-lsp-session.use-case';
import { ListLspSessionsUseCase } from '../../domain/use-cases/list-lsp-sessions.use-case';
import { SendLspMessageUseCase } from '../../domain/use-cases/send-lsp-message.use-case';
import { StartLspSessionUseCase } from '../../domain/use-cases/start-lsp-session.use-case';
import { SubscribeLspMessagesUseCase } from '../../domain/use-cases/subscribe-lsp-messages.use-case';
import { LspDestroyInput, LspMessageOutput, LspSendInput, LspSessionOutput, LspSubscribeInput, StartLspSessionInput } from '../dtos/lsp.dtos';
import { LspFormatter } from '../formatters/lsp.formatter';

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

  @Mutation({ input: LspDestroyInput })
  destroySession(@Input() sessionId: string) {
    this.destroyLspSessionUseCase.execute(sessionId);
  }

  @Subscription({ input: LspSubscribeInput, output: LspMessageOutput })
  async *subscribe(@Input() sessionId: string) {
    yield* this.subscribeLspMessagesUseCase.execute(sessionId);
  }
}
