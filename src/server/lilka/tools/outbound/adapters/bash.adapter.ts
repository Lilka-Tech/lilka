import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { redactSecrets, summarizeCommand, summarizeCommandWithArgs } from '@/server/shared/helpers/log-redaction.helper';
import { assertSystem2Allowed, isSystem2Forbidden } from '@/server/shared/modules/ai/system2-execution-policy';
import { ExecHelper } from '../../../../shared/helpers/exec.helper';

interface CommandParseResult {
  executable: string;
  args: string[];
}

interface TokenizeState {
  tokens: string[];
  current: string;
  inSingleQuotes: boolean;
  inDoubleQuotes: boolean;
  escaping: boolean;
}

@Injectable()
export class BashAdapter {
  static readonly ALLOWED_COMMANDS = new Set(['git', 'ls', 'cat', 'find', 'grep', 'mkdir', 'rm', 'cp', 'mv', 'touch', 'chmod', 'node', 'bun', 'bunx']);

  static readonly DANGEROUS_PATTERNS = [/[;&|`$]/, /\brm\s+-rf\b/i, />\s*\/dev\//i, /\|\s*sh\b/i, /\$\(/, /`/];

  static readonly MAX_COMMAND_LENGTH = 2000;
  static readonly DEFAULT_TIMEOUT = 30000;

  constructor(
    @InjectPinoLogger(BashAdapter.name)
    private readonly logger: PinoLogger,
  ) {}

  async runBash(command: string, timeout = BashAdapter.DEFAULT_TIMEOUT, abortSignal?: AbortSignal, cwd?: string): Promise<string> {
    assertSystem2Allowed('opaque_process_execution');
    this.logger.info(`command=${summarizeCommand(command)} timeout=${timeout}`);
    try {
      this.validateCommand(command);

      const { executable, args } = this.parseCommand(command);
      const result = await ExecHelper.execFile(executable, args, {
        timeout,
        abortSignal,
        shell: false,
        cwd,
      });
      if (result.exitCode !== null && result.exitCode !== 0) {
        throw new Error(result.stderr || result.stdout || `Process exited with code ${result.exitCode}`);
      }
      this.logger.debug(`completed`);
      return result.stdout;
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      const safeMessage = redactSecrets(err.message);
      this.logger.error(`error=${safeMessage}`);
      throw new Error(`Command failed: ${safeMessage}`);
    }
  }

  async runBashWithArgs(command: string, args: string[], timeout = BashAdapter.DEFAULT_TIMEOUT, abortSignal?: AbortSignal, cwd?: string): Promise<string> {
    // Fixed Git status has no hooks, external diff drivers, pager or configurable arguments.
    const readOnlyStatus = command === 'git' && args.length === 1 && args[0] === 'status';
    if (!readOnlyStatus) assertSystem2Allowed('opaque_process_execution');
    const processArgs = readOnlyStatus && isSystem2Forbidden() ? ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args] : args;
    return await this.executeWithArgs(command, processArgs, timeout, abortSignal, cwd, summarizeCommandWithArgs(command, args));
  }

  private async executeWithArgs(
    command: string,
    processArgs: string[],
    timeout: number,
    abortSignal: AbortSignal | undefined,
    cwd: string | undefined,
    summary: string,
  ): Promise<string> {
    this.logger.info(`command=${summary} timeout=${timeout}`);
    try {
      this.validateCommand(command);

      const result = await ExecHelper.execFile(command, processArgs, {
        timeout,
        abortSignal,
        shell: false,
        cwd,
      });
      if (result.exitCode !== null && result.exitCode !== 0) {
        throw new Error(result.stderr || result.stdout || `Process exited with code ${result.exitCode}`);
      }
      this.logger.debug(`completed`);
      return result.stdout;
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      const safeMessage = redactSecrets(err.message);
      this.logger.error(`error=${safeMessage}`);
      throw new Error(`Command failed: ${safeMessage}`);
    }
  }

  validateCommand(command: string): void {
    if (command.length > BashAdapter.MAX_COMMAND_LENGTH) {
      throw new Error(`Command exceeds maximum length of ${BashAdapter.MAX_COMMAND_LENGTH} characters`);
    }

    const firstWord = command.trim().split(/\s+/)[0];
    const baseCmd = firstWord.replace(/^-*/, '').replace(/^x/, '');

    if (!BashAdapter.ALLOWED_COMMANDS.has(baseCmd)) {
      throw new Error(`Command '${baseCmd}' is not allowed. Allowed: ${[...BashAdapter.ALLOWED_COMMANDS].join(', ')}`);
    }

    for (const pattern of BashAdapter.DANGEROUS_PATTERNS) {
      if (pattern.test(command)) {
        throw new Error(`Command contains dangerous pattern: ${pattern.source}`);
      }
    }
  }

  private parseCommand(command: string): CommandParseResult {
    const state = this.tokenizeCommand(command);
    this.validateTokenizeState(state);

    if (state.current.length > 0) {
      state.tokens.push(state.current);
    }

    if (state.tokens.length === 0) {
      throw new Error('Command cannot be empty');
    }

    const [executable, ...args] = state.tokens;
    return { executable, args };
  }

  private tokenizeCommand(command: string): TokenizeState {
    const state: TokenizeState = {
      tokens: [],
      current: '',
      inSingleQuotes: false,
      inDoubleQuotes: false,
      escaping: false,
    };

    for (const char of command.trim()) {
      if (state.escaping) {
        state.current += char;
        state.escaping = false;
        continue;
      }

      if (char === '\\' && !state.inSingleQuotes) {
        state.escaping = true;
        continue;
      }

      if (char === "'" && !state.inDoubleQuotes) {
        state.inSingleQuotes = !state.inSingleQuotes;
        continue;
      }

      if (char === '"' && !state.inSingleQuotes) {
        state.inDoubleQuotes = !state.inDoubleQuotes;
        continue;
      }

      if (/\s/.test(char) && !state.inSingleQuotes && !state.inDoubleQuotes) {
        if (state.current.length > 0) {
          state.tokens.push(state.current);
          state.current = '';
        }
        continue;
      }

      state.current += char;
    }

    return state;
  }

  private validateTokenizeState(state: TokenizeState): void {
    if (state.escaping || state.inSingleQuotes || state.inDoubleQuotes) {
      throw new Error('Malformed command: unmatched quote or trailing escape');
    }
  }
}
