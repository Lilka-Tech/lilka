import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { assertGenerationAllowed } from '@/server/shared/modules/ai/generation-execution-policy';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import { TerminalPathValidatorContract } from '../contracts/terminal-path-validator.contract';
import { TERMINAL_SESSION_POLICY, type TerminalSessionPolicy } from '../policies/terminal-session.policy';
import { type ShellCommandResult, TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class RunShellCommandUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    private readonly pathValidator: TerminalPathValidatorContract,
    private readonly workspaceCommandSafety: WorkspaceCommandSafetyService,
    @InjectPinoLogger(RunShellCommandUseCase.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(TERMINAL_SESSION_POLICY)
    _policy?: Partial<TerminalSessionPolicy>,
  ) {}

  async execute(options: { command: string; cwd?: string; timeoutMs?: number; abortSignal?: AbortSignal }): Promise<ShellCommandResult> {
    assertGenerationAllowed('opaque_shell_execution');
    const command = options.command?.trim();
    if (!command) {
      throw new BadRequestException('Shell command is required');
    }

    const cwdInput = options.cwd?.trim() || process.cwd();
    const cwd = await this.pathValidator.validatePath(cwdInput);
    this.workspaceCommandSafety.assertShellCommandAllowed(command);

    this.logger.info(`Executing run_shell in ${cwd}`);
    return this.terminalSessionService.runCommand({
      cwd,
      command,
      timeoutMs: options.timeoutMs,
      abortSignal: options.abortSignal,
    });
  }
}
