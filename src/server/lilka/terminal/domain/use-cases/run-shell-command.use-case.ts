import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TerminalPathValidatorContract } from '../contracts/terminal-path-validator.contract';
import { mergeTerminalSessionPolicy } from '../policies/merge-terminal-session.policy';
import { TERMINAL_SESSION_POLICY, type TerminalSessionPolicy } from '../policies/terminal-session.policy';
import { type ShellCommandResult, TerminalSessionService } from '../services/terminal-session.service';

@Injectable()
export class RunShellCommandUseCase {
  private readonly policy: TerminalSessionPolicy;

  constructor(
    private readonly terminalSessionService: TerminalSessionService,
    private readonly pathValidator: TerminalPathValidatorContract,
    @InjectPinoLogger(RunShellCommandUseCase.name)
    private readonly logger: PinoLogger,
    @Optional()
    @Inject(TERMINAL_SESSION_POLICY)
    policy?: Partial<TerminalSessionPolicy>,
  ) {
    this.policy = mergeTerminalSessionPolicy(policy);
  }

  async execute(options: { command: string; cwd?: string; timeoutMs?: number; abortSignal?: AbortSignal }): Promise<ShellCommandResult> {
    const command = options.command?.trim();
    if (!command) {
      throw new BadRequestException('Shell command is required');
    }

    const cwdInput = options.cwd?.trim() || process.cwd();
    const cwd = await this.pathValidator.validatePath(cwdInput);

    this.logger.info(`Executing run_shell in ${cwd}`);
    return this.terminalSessionService.runCommand({
      cwd,
      command,
      timeoutMs: options.timeoutMs,
      abortSignal: options.abortSignal,
    });
  }

}
