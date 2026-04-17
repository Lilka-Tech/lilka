import { Module } from '@nestjs/common';
import { LanguageServerContract } from './domain/contracts/language-server.contract';
import { DestroyLspSessionUseCase } from './domain/use-cases/destroy-lsp-session.use-case';
import { ListLspSessionsUseCase } from './domain/use-cases/list-lsp-sessions.use-case';
import { SendLspMessageUseCase } from './domain/use-cases/send-lsp-message.use-case';
import { StartLspSessionUseCase } from './domain/use-cases/start-lsp-session.use-case';
import { SubscribeLspMessagesUseCase } from './domain/use-cases/subscribe-lsp-messages.use-case';
import { LspFormatter } from './inbound/formatters/lsp.formatter';
import { LspRouter } from './inbound/routers/lsp.router';
import { LanguageServerAdapter } from './outbound/adapters/language-server.adapter';

@Module({
  providers: [
    LspRouter,
    LspFormatter,
    StartLspSessionUseCase,
    SendLspMessageUseCase,
    SubscribeLspMessagesUseCase,
    DestroyLspSessionUseCase,
    ListLspSessionsUseCase,
    LanguageServerAdapter,
    {
      provide: LanguageServerContract,
      useClass: LanguageServerAdapter,
    },
  ],
  exports: [LanguageServerContract],
})
export class LspModule {}
