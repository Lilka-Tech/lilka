import { Module } from '@nestjs/common';
import { TerminalServiceContract } from './domain/contracts/terminal-service.contract';
import { TerminalService } from './domain/services/terminal.service';
import { CreateTerminalSessionUseCase } from './domain/use-cases/create-terminal-session.use-case';
import { DestroyTerminalSessionUseCase } from './domain/use-cases/destroy-terminal-session.use-case';
import { GetTerminalSessionUseCase } from './domain/use-cases/get-terminal-session.use-case';
import { ListTerminalSessionsUseCase } from './domain/use-cases/list-terminal-sessions.use-case';
import { ResizeTerminalUseCase } from './domain/use-cases/resize-terminal.use-case';
import { SubscribeTerminalOutputUseCase } from './domain/use-cases/subscribe-terminal-output.use-case';
import { SubscribeTerminalSessionsUseCase } from './domain/use-cases/subscribe-terminal-sessions.use-case';
import { WriteTerminalInputUseCase } from './domain/use-cases/write-terminal-input.use-case';
import { TerminalRouter } from './inbound/routers/terminal.router';
import { TerminalAdapter } from './outbound/adapters/terminal.adapter';
import { TerminalLifecycleAdapter } from './outbound/adapters/terminal-lifecycle.adapter';

@Module({
  providers: [
    TerminalRouter,
    TerminalService,
    TerminalLifecycleAdapter,
    TerminalAdapter,
    CreateTerminalSessionUseCase,
    WriteTerminalInputUseCase,
    ResizeTerminalUseCase,
    DestroyTerminalSessionUseCase,
    ListTerminalSessionsUseCase,
    GetTerminalSessionUseCase,
    SubscribeTerminalOutputUseCase,
    SubscribeTerminalSessionsUseCase,
    {
      provide: TerminalServiceContract,
      useClass: TerminalAdapter,
    },
  ],
  exports: [
    TerminalService,
    TerminalServiceContract,
    CreateTerminalSessionUseCase,
    WriteTerminalInputUseCase,
    ResizeTerminalUseCase,
    DestroyTerminalSessionUseCase,
    ListTerminalSessionsUseCase,
    GetTerminalSessionUseCase,
    SubscribeTerminalOutputUseCase,
    SubscribeTerminalSessionsUseCase,
  ],
})
export class TerminalModule {}
