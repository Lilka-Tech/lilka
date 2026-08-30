import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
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

  async execute(options: { cols: number; rows: number; projectId: string; initialRelativePath?: string }): Promise<TerminalSession> {
    this.logger.info(`Creating terminal session (cols=${options.cols}, rows=${options.rows})`);
    const listed = await this.worktrees.listProjectWorktrees(options.projectId);
    const selection = listed.selection ?? (await this.worktrees.defaultSelection(options.projectId));
    const terminalSessionId = randomUUID();
    const workspacePath = await this.worktrees.resolveExecutionPath('task', `terminal-${terminalSessionId}`, selection);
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
