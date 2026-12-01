import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import type { WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import type { TerminalSession } from '../entities/terminal-session.entity';
import { TERMINAL_SESSION_POLICY, type TerminalSessionPolicy } from '../policies/terminal-session.policy';
import { TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class CreateTerminalSessionUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    @InjectPinoLogger(CreateTerminalSessionUseCase.name)
    private readonly logger: PinoLogger,
    private readonly worktrees: WorktreeService,
    @Optional()
    @Inject(TERMINAL_SESSION_POLICY)
    _policy?: Partial<TerminalSessionPolicy>,
  ) {}

  async execute(options: {
    cols: number;
    rows: number;
    projectId: string;
    worktreePath?: string;
    repositoryPath?: string;
    selection?: WorkspaceSelection;
  }): Promise<TerminalSession> {
    this.logger.info(`Creating terminal session (cols=${options.cols}, rows=${options.rows}, cwd pending)`);
    const terminalSessionId = randomUUID();
    const workspacePath = await this.worktrees.resolveInteractiveTerminalPath(options.projectId, {
      worktreePath: options.worktreePath,
      repositoryPath: options.repositoryPath,
      selection: options.selection,
    });
    this.logger.info(`Creating terminal session ${terminalSessionId} at ${workspacePath}`);
    return this.terminalSessionService.create({
      id: terminalSessionId,
      cols: options.cols,
      rows: options.rows,
      cwd: workspacePath,
      sandboxRoot: workspacePath,
      deniedReadPaths: [],
      projectId: options.projectId,
    });
  }
}
