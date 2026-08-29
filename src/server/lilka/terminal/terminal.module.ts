import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ChangeScopesModule } from '@/server/lilka/change-scopes/change-scopes.module';
import { TigModule } from '@/server/lilka/tig/tig.module';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { TigGitSandboxPolicyService } from '@/server/shared/services/tig-git-sandbox-policy.service';
import { TerminalPtyContract } from './domain/contracts/terminal-pty.contract';
import { DEFAULT_TERMINAL_SESSION_POLICY, TERMINAL_SESSION_POLICY } from './domain/policies/terminal-session.policy';
import { TerminalSessionService } from './domain/services/terminal-session.service';
import { CreateTerminalSessionUseCase } from './domain/use-cases/create-terminal-session.use-case';
import { DestroyTerminalSessionUseCase } from './domain/use-cases/destroy-terminal-session.use-case';
import { GetTerminalSessionUseCase } from './domain/use-cases/get-terminal-session.use-case';
import { ListTerminalSessionsUseCase } from './domain/use-cases/list-terminal-sessions.use-case';
import { ResizeTerminalUseCase } from './domain/use-cases/resize-terminal.use-case';
import { RunShellCommandUseCase } from './domain/use-cases/run-shell-command.use-case';
import { SubscribeTerminalOutputUseCase } from './domain/use-cases/subscribe-terminal-output.use-case';
import { SubscribeTerminalSessionsUseCase } from './domain/use-cases/subscribe-terminal-sessions.use-case';
import { WriteTerminalInputUseCase } from './domain/use-cases/write-terminal-input.use-case';
import { TerminalRouter } from './inbound/routers/terminal.router';
import { BunPtyAdapter } from './outbound/adapters/bun-pty.adapter';
import { TerminalLifecycleAdapter } from './outbound/adapters/terminal-lifecycle.adapter';
import { TigTerminalWorkspaceService } from './domain/services/tig-terminal-workspace.service';
import { TigTerminalGitBrokerService } from './domain/services/tig-terminal-git-broker.service';
import { TigSessionEntity } from '@/server/lilka/tig/domain/entities/tig-session.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ProjectEntity, TigSessionEntity]), TigModule, ChangeScopesModule],
  providers: [
    TerminalRouter,
    TerminalSessionService,
    TerminalLifecycleAdapter,
    TigTerminalWorkspaceService,
    TigTerminalGitBrokerService,
    TigGitSandboxPolicyService,
    FileValidationService,
    FilesystemTerminalPathValidatorAdapter,
    {
      provide: TerminalPtyContract,
      useClass: BunPtyAdapter,
    },
    {
      provide: TerminalPathValidatorContract,
      useClass: FilesystemTerminalPathValidatorAdapter,
    },
    {
      provide: TERMINAL_SESSION_POLICY,
      useValue: DEFAULT_TERMINAL_SESSION_POLICY,
    },
    CreateTerminalSessionUseCase,
    WriteTerminalInputUseCase,
    ResizeTerminalUseCase,
    DestroyTerminalSessionUseCase,
    ListTerminalSessionsUseCase,
    GetTerminalSessionUseCase,
    SubscribeTerminalOutputUseCase,
    SubscribeTerminalSessionsUseCase,
    RunShellCommandUseCase,
  ],
  exports: [TerminalSessionService, RunShellCommandUseCase],
})
export class TerminalModule {}
import { TerminalPathValidatorContract } from './domain/contracts/terminal-path-validator.contract';
import { FilesystemTerminalPathValidatorAdapter } from './outbound/adapters/filesystem-terminal-path-validator.adapter';
