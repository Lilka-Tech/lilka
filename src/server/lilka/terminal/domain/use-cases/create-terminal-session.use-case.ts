import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TerminalPathValidatorContract } from '../contracts/terminal-path-validator.contract';
import type { TerminalSession } from '../entities/terminal-session.entity';
import { TERMINAL_SESSION_POLICY, type TerminalSessionPolicy } from '../policies/terminal-session.policy';
import { TerminalSessionService } from '../services/terminal-session.service';
import { TigTerminalWorkspaceService } from '../services/tig-terminal-workspace.service';
import { TigTerminalGitBrokerService } from '../services/tig-terminal-git-broker.service';

@Injectable()
export class CreateTerminalSessionUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    private readonly pathValidator: TerminalPathValidatorContract,
    @InjectPinoLogger(CreateTerminalSessionUseCase.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(TERMINAL_SESSION_POLICY)
    _policy?: Partial<TerminalSessionPolicy>,
    @Optional() private readonly tigWorkspace?: TigTerminalWorkspaceService,
    @Optional() private readonly tigGitBroker?: TigTerminalGitBrokerService,
  ) {}

  async execute(options: { cols: number; rows: number; cwd?: string; projectId?: string; tigRootId?: string; initialRelativePath?: string }): Promise<TerminalSession> {
    this.logger.info(`Creating terminal session (cols=${options.cols}, rows=${options.rows})`);
    const prepared = await this.tigWorkspace?.prepare(options);
    if (prepared) {
      const env = await this.tigGitBroker?.authorize(prepared.terminalSessionId, prepared.scopeId, prepared.workspacePath);
      return this.terminalSessionService.create({
      id: prepared.terminalSessionId, cols: options.cols, rows: options.rows, cwd: prepared.initialCwd,
      sandboxRoot: prepared.workspacePath, deniedReadPaths: prepared.deniedReadPaths,
      projectId: prepared.projectId, tigRootId: prepared.tigRootId, scopeId: prepared.scopeId,
      env,
      onCheckpoint: async (close) => {
        try { await this.tigWorkspace!.checkpointAndIntegrate(prepared.scopeId, close); }
        finally { if (close) this.tigGitBroker?.revoke(prepared.terminalSessionId, prepared.scopeId); }
      },
    });
    }
    const trimmedCwd = options.cwd?.trim() ?? '';
    if (!trimmedCwd) {
      throw new BadRequestException('Terminal cwd is required');
    }
    const cwd = await this.pathValidator.validatePath(trimmedCwd);
    return this.terminalSessionService.create({ cols: options.cols, rows: options.rows, cwd });
  }
}
