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
    const { stdout } = await execAsync(command, { timeout, shell: false });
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
