import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ManagedGitPolicyService } from '@/server/shared/services/managed-git-policy.service';
import { TerminalPathValidatorContract } from '../contracts/terminal-path-validator.contract';
import { TERMINAL_SESSION_POLICY, type TerminalSessionPolicy } from '../policies/terminal-session.policy';
import { type ShellCommandResult, TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class RunShellCommandUseCase {
  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    private readonly pathValidator: TerminalPathValidatorContract,
    private readonly managedGitPolicy: ManagedGitPolicyService,
    @InjectPinoLogger(RunShellCommandUseCase.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(TERMINAL_SESSION_POLICY)
    _policy?: Partial<TerminalSessionPolicy>,
  ) {}

  async execute(options: { command: string; cwd?: string; timeoutMs?: number; abortSignal?: AbortSignal }): Promise<ShellCommandResult> {
    const command = options.command?.trim();
    if (!command) {
      throw new BadRequestException('Shell command is required');
    }

    const cwdInput = options.cwd?.trim() || process.cwd();
    const cwd = await this.pathValidator.validatePath(cwdInput);
    this.managedGitPolicy.assertShellCommandAllowed(command);

    this.logger.info(`Executing run_shell in ${cwd}`);
    return this.terminalSessionService.runCommand({
      cwd,
      command,
      timeoutMs: options.timeoutMs,
      abortSignal: options.abortSignal,
    });
  }
}
