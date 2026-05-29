import { Module } from '@nestjs/common';
import { FilesystemModule } from '../filesystem/filesystem.module';
import { TerminalPtyContract } from './domain/contracts/terminal-pty.contract';
import { TerminalSessionService } from './domain/services/terminal-session.service';
import { CreateTerminalSessionUseCase } from './domain/use-cases/create-terminal-session.use-case';
import { DestroyTerminalSessionUseCase } from './domain/use-cases/destroy-terminal-session.use-case';
import { GetTerminalSessionUseCase } from './domain/use-cases/get-terminal-session.use-case';
import { ListTerminalSessionsUseCase } from './domain/use-cases/list-terminal-sessions.use-case';
import { ResizeTerminalUseCase } from './domain/use-cases/resize-terminal.use-case';
import { SubscribeTerminalOutputUseCase } from './domain/use-cases/subscribe-terminal-output.use-case';
import { SubscribeTerminalSessionsUseCase } from './domain/use-cases/subscribe-terminal-sessions.use-case';
import { WriteTerminalInputUseCase } from './domain/use-cases/write-terminal-input.use-case';
import { TerminalRouter } from './inbound/routers/terminal.router';
import { BunPtyAdapter } from './outbound/adapters/bun-pty.adapter';
import { TerminalLifecycleAdapter } from './outbound/adapters/terminal-lifecycle.adapter';

@Module({
  imports: [FilesystemModule],
  providers: [
    TerminalRouter,
    TerminalSessionService,
    TerminalLifecycleAdapter,
    {
      provide: TerminalPtyContract,
      useClass: BunPtyAdapter,
    },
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
    TerminalSessionService,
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
