import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const execAsync = promisify(execFile);

export const ALLOWED_COMMANDS = new Set([
  'git',
  'ls',
  'cat',
  'find',
  'grep',
  'mkdir',
  'rm',
  'cp',
  'mv',
  'touch',
  'chmod',
  'node',
  'npx',
  'npm',
  'bun',
]);

export const DANGEROUS_PATTERNS = [
  /[;&|`$]/,
  /\brm\s+-rf\b/i,
  />\s*\/dev\//i,
  /\|\s*sh\b/i,
  /\$\(/,
  /`/,
];

export const MAX_COMMAND_LENGTH = 2000;
export const DEFAULT_TIMEOUT = 30000;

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

function parseCommand(command: string): CommandParseResult {
  const state = tokenizeCommand(command);
  validateTokenizeState(state);

  if (state.current.length > 0) {
    state.tokens.push(state.current);
  }

  if (state.tokens.length === 0) {
    throw new Error('Command cannot be empty');
  }

  const [executable, ...args] = state.tokens;
  return { executable, args };
}

function tokenizeCommand(command: string): TokenizeState {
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

function validateTokenizeState(state: TokenizeState): void {
  if (state.escaping || state.inSingleQuotes || state.inDoubleQuotes) {
    throw new Error('Malformed command: unmatched quote or trailing escape');
  }
}

export function validateCommand(command: string): void {
  if (command.length > MAX_COMMAND_LENGTH) {
    throw new Error(`Command exceeds maximum length of ${MAX_COMMAND_LENGTH} characters`);
  }

  const firstWord = command.trim().split(/\s+/)[0];
  const baseCmd = firstWord.replace(/^-*/, '').replace(/^x/, '');

  if (!ALLOWED_COMMANDS.has(baseCmd)) {
    throw new Error(
      `Command '${baseCmd}' is not allowed. Allowed: ${[...ALLOWED_COMMANDS].join(', ')}`,
    );
  }

  for (const pattern of DANGEROUS_PATTERNS) {
    if (pattern.test(command)) {
      throw new Error(`Command contains dangerous pattern: ${pattern.source}`);
    }
  }
}

export async function runBash(command: string, timeout = DEFAULT_TIMEOUT): Promise<string> {
  validateCommand(command);

  try {
    const { executable, args } = parseCommand(command);
    const { stdout } = await execAsync(executable, args, { timeout, shell: false });
    return stdout;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Command failed: ${error.message}`);
    }
    throw error;
  }
}

export async function runBashWithArgs(
  command: string,
  args: string[],
  timeout = DEFAULT_TIMEOUT,
): Promise<string> {
  validateCommand(command);

  try {
    const { stdout } = await execAsync(command, args, { timeout, shell: false });
    return stdout;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Command failed: ${error.message}`);
    }
    throw error;
  }
}
