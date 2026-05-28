import { Module } from '@nestjs/common';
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
import { TerminalLifecycleAdapter } from './outbound/adapters/terminal-lifecycle.adapter';

@Module({
  providers: [
    TerminalRouter,
    TerminalService,
    TerminalLifecycleAdapter,
    CreateTerminalSessionUseCase,
    WriteTerminalInputUseCase,
    ResizeTerminalUseCase,
    DestroyTerminalSessionUseCase,
    ListTerminalSessionsUseCase,
    GetTerminalSessionUseCase,
    SubscribeTerminalOutputUseCase,
    SubscribeTerminalSessionsUseCase,
  ],
  exports: [
    TerminalService,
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
