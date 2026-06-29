import { Module } from '@nestjs/common';
import { LspContract } from './domain/contracts/lsp.contract';
import { SubscribeLspMessagesUseCase } from './domain/use-cases/subscribe-lsp-messages.use-case';
import { LspRouter } from './inbound/routers/lsp.router';
import { LspAdapter } from './outbound/adapters/lsp.adapter';
import { JavascriptLspStrategyAdapter } from './outbound/adapters/strategies/javascript-lsp.strategy';
import { PythonLspStrategyAdapter } from './outbound/adapters/strategies/python-lsp.strategy';
import { RustLspStrategyAdapter } from './outbound/adapters/strategies/rust-lsp.strategy';
import { TypescriptLspStrategyAdapter } from './outbound/adapters/strategies/typescript-lsp.strategy';

@Module({
  providers: [
    LspRouter,
    LspAdapter,
    TypescriptLspStrategyAdapter,
    JavascriptLspStrategyAdapter,
    PythonLspStrategyAdapter,
    RustLspStrategyAdapter,
    SubscribeLspMessagesUseCase,
    {
      provide: LspContract,
      useExisting: LspAdapter,
    },
  ],
  exports: [LspContract],
})
export class LspModule {}
