import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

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

export class BashUtil {
  static readonly execAsync = promisify(execFile);

  static readonly ALLOWED_COMMANDS = new Set(['git', 'ls', 'cat', 'find', 'grep', 'mkdir', 'rm', 'cp', 'mv', 'touch', 'chmod', 'node', 'npx', 'npm', 'bun']);

  static readonly DANGEROUS_PATTERNS = [/[;&|`$]/, /\brm\s+-rf\b/i, />\s*\/dev\//i, /\|\s*sh\b/i, /\$\(/, /`/];

  static readonly MAX_COMMAND_LENGTH = 2000;
  static readonly DEFAULT_TIMEOUT = 30000;

  private static parseCommand(command: string): CommandParseResult {
    const state = BashUtil.tokenizeCommand(command);
    BashUtil.validateTokenizeState(state);

    if (state.current.length > 0) {
      state.tokens.push(state.current);
    }

    if (state.tokens.length === 0) {
      throw new Error('Command cannot be empty');
    }

    const [executable, ...args] = state.tokens;
    return { executable, args };
  }

  private static tokenizeCommand(command: string): TokenizeState {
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

  private static validateTokenizeState(state: TokenizeState): void {
    if (state.escaping || state.inSingleQuotes || state.inDoubleQuotes) {
      throw new Error('Malformed command: unmatched quote or trailing escape');
    }
  }

  static validateCommand(command: string): void {
    if (command.length > BashUtil.MAX_COMMAND_LENGTH) {
      throw new Error(`Command exceeds maximum length of ${BashUtil.MAX_COMMAND_LENGTH} characters`);
    }

    const firstWord = command.trim().split(/\s+/)[0];
    const baseCmd = firstWord.replace(/^-*/, '').replace(/^x/, '');

    if (!BashUtil.ALLOWED_COMMANDS.has(baseCmd)) {
      throw new Error(`Command '${baseCmd}' is not allowed. Allowed: ${[...BashUtil.ALLOWED_COMMANDS].join(', ')}`);
    }

    for (const pattern of BashUtil.DANGEROUS_PATTERNS) {
      if (pattern.test(command)) {
        throw new Error(`Command contains dangerous pattern: ${pattern.source}`);
      }
    }
  }

  static async runBash(command: string, timeout = BashUtil.DEFAULT_TIMEOUT): Promise<string> {
    BashUtil.validateCommand(command);

    try {
      const { executable, args } = BashUtil.parseCommand(command);
      const { stdout } = await BashUtil.execAsync(executable, args, { timeout, shell: false });
      return stdout;
    } catch (error) {
      if (error instanceof Error) {
        throw new Error(`Command failed: ${error.message}`);
      }
      throw error;
    }
  }

  static async runBashWithArgs(command: string, args: string[], timeout = BashUtil.DEFAULT_TIMEOUT): Promise<string> {
    BashUtil.validateCommand(command);

    try {
      const { stdout } = await BashUtil.execAsync(command, args, { timeout, shell: false });
      return stdout;
    } catch (error) {
      if (error instanceof Error) {
        throw new Error(`Command failed: ${error.message}`);
      }
      throw error;
    }
  }
}
