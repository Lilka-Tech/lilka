export type ShellToolSpec = {
  slug: string;
  /** Tool group; defaults to `shell`. */
  pack?: string;
  description: string;
  parameters: Record<string, unknown>;
  source: string;
};

export const SHELL_SHARED = `import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';

export type ToolContext = { projectRoot?: string | null };
export type CommandResult = { output: string; exitCode: number | null; signal: string | null; timedOut: boolean };

const MAX_OUTPUT = 2_000_000;
const MAX_TIMEOUT_MS = 120_000;
const SAFE_ENV_KEYS = ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'TZ', 'TERM', 'SYSTEMROOT', 'COMSPEC', 'PATHEXT'] as const;

function safeEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of SAFE_ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

export function projectRoot(context: ToolContext): string {
  const root = context.projectRoot?.trim();
  if (!root) throw new Error('This tool requires an active project workspace');
  try {
    return realpathSync(resolve(root));
  } catch {
    return resolve(root);
  }
}

export function resolveCwd(input: unknown, context: ToolContext): string {
  const root = projectRoot(context);
  if (typeof input !== 'string' || !input.trim()) return root;
  const candidate = resolve(root, input);
  let canonical = candidate;
  try {
    canonical = realpathSync(candidate);
  } catch {
    // Let spawn report ENOENT if missing, while still enforcing lexical boundary below.
  }
  const rel = relative(root, canonical);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Working directory is outside the workspace');
  return canonical;
}

export function resolveWorkspaceArg(inputPath: string, cwd: string, context: ToolContext): string {
  const root = projectRoot(context);
  const candidate = resolve(cwd, inputPath);
  let canonical = candidate;
  try {
    canonical = realpathSync(candidate);
  } catch {
    // Allow tool to surface ENOENT if missing while checking lexical containment.
  }
  const rel = relative(root, canonical);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('Path "' + inputPath + '" is outside the workspace boundary');
  }
  const normalized = canonical.replaceAll('\\\\', '/');
  const fileName = basename(normalized);
  if (
    fileName === '.local-secret-cache-key' ||
    fileName === '.oauth-key' ||
    ((fileName === '.env' || fileName.startsWith('.env.')) &&
      fileName !== '.env.example' &&
      fileName !== '.env.sample' &&
      fileName !== '.env.template' &&
      (normalized.includes('/.agents/') || normalized.endsWith('/.agents/.env')))
  ) {
    throw new Error('Access to secret file "' + fileName + '" is blocked. Use request_secrets instead.');
  }
  return canonical;
}

export function quote(value: string): string {
  return "'" + String(value).replace(/'/g, "'\\\\''") + "'";
}

export function run(command: string, cwd: string, timeoutMs = MAX_TIMEOUT_MS): Promise<CommandResult> {
  return new Promise((resolvePromise, reject) => {
    const shell = process.platform === 'win32' ? 'cmd.exe' : (process.env.SHELL || '/bin/sh');
    const shellArgs = process.platform === 'win32' ? ['/c', command] : ['-lc', command];
    const child = spawn(shell, shellArgs, { cwd, env: safeEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const append = (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.length > MAX_OUTPUT) child.kill('SIGKILL');
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, Math.min(Math.max(timeoutMs, 1000), MAX_TIMEOUT_MS));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      resolvePromise({ output, exitCode, signal: signal ?? null, timedOut });
    });
  });
}
`;

const shellTool = (slug: string, description: string, parameters: Record<string, unknown>, source: string, pack?: string): ShellToolSpec => ({
  slug,
  description,
  parameters,
  source,
  ...(pack ? { pack } : {}),
});

const CWD_PROP = { cwd: { type: 'string', description: 'Working directory. Defaults to the current workspace path.' } };

export const SHELL_TOOL_SPECS: readonly ShellToolSpec[] = [
  shellTool(
    'run_shell',
    'Execute a shell command in the workspace. Returns combined stdout/stderr output, exit code, signal, and timeout status. Use for build/test commands, repository inspection, and CLI tools when no narrower tool exists. Prefer read-only commands before mutations and avoid destructive commands unless the user clearly asked for them.',
    {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute exactly as written.' },
        cwd: { type: 'string', description: 'Working directory. Defaults to the current workspace path.' },
        timeoutMs: { type: 'number', description: 'Optional timeout in milliseconds (max 120000)' },
      },
      required: ['command'],
    },
    `import { resolveCwd, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const command = String(input.command ?? '');
  if (!command.trim()) throw new Error('Command is required');
  return run(command, resolveCwd(input.cwd, context), Number(input.timeoutMs ?? 120_000));
}
`,
    'system',
  ),
  shellTool(
    'rtk_filter_text',
    'Filter verbose terminal or log text through the local RTK pipe before it reaches the model. Used by project Hooks after run_shell; not a substitute for run_shell itself.',
    { type: 'object', properties: { text: { type: 'string', description: 'Raw combined stdout/stderr text to compress.' } }, required: ['text'] },
    `import { spawn } from 'node:child_process';

export default async function execute(input: Record<string, unknown>): Promise<{ output: string }> {
  const text = String(input.text ?? '');
  return new Promise((resolvePromise, reject) => {
    const child = spawn('rtk', ['pipe'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), 30_000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => (stdout += chunk));
    child.stderr.on('data', (chunk: string) => (stderr += chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolvePromise({ output: stdout });
      else reject(new Error('RTK_TRANSFORM_FAILED' + (stderr ? ': ' + stderr.slice(0, 400) : '')));
    });
    child.stdin.end(text);
  });
}
`,
    'system',
  ),
  shellTool(
    'shell_print_work_directory',
    'Print the current working directory / current folder (pwd). Use this to confirm or report the current working directory the request is about.',
    { type: 'object', properties: { ...CWD_PROP }, required: [] },
    `import { resolveCwd, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return run('pwd', resolveCwd(input.cwd, context));
}
`,
  ),
  shellTool(
    'shell_ls',
    'List directory contents (ls). Optionally show a long listing and hidden entries.',
    {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to list. Defaults to the working directory.' },
        all: { type: 'boolean', description: 'Include hidden entries (-a).' },
        long: { type: 'boolean', description: 'Use the long listing format (-l).' },
        ...CWD_PROP,
      },
      required: [],
    },
    `import { quote, resolveCwd, resolveWorkspaceArg, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const cwd = resolveCwd(input.cwd, context);
  const flags = (input.long ? 'l' : '') + (input.all ? 'a' : '');
  const target = typeof input.path === 'string' && input.path ? ' -- ' + quote(resolveWorkspaceArg(input.path, cwd, context)) : '';
  return run('ls' + (flags ? ' -' + flags : '') + target, cwd);
}
`,
  ),
  shellTool(
    'shell_cat',
    'Print the contents of one or more files (cat). Prefer for small text files.',
    {
      type: 'object',
      properties: {
        paths: { type: 'array', items: { type: 'string' }, description: 'One or more file paths to print.' },
        numberLines: { type: 'boolean', description: 'Number the output lines (-n).' },
        ...CWD_PROP,
      },
      required: ['paths'],
    },
    `import { quote, resolveCwd, resolveWorkspaceArg, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const cwd = resolveCwd(input.cwd, context);
  const paths = Array.isArray(input.paths) ? input.paths.map((item) => resolveWorkspaceArg(String(item), cwd, context)) : [];
  if (paths.length === 0) throw new Error('At least one path is required');
  return run('cat' + (input.numberLines ? ' -n' : '') + ' -- ' + paths.map(quote).join(' '), cwd);
}
`,
  ),
  shellTool(
    'shell_head',
    'Print the first lines of a file (head). Defaults to 10 lines.',
    {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File to read.' },
        lines: { type: 'number', description: 'Number of leading lines to print (-n). Defaults to 10.' },
        ...CWD_PROP,
      },
      required: ['path'],
    },
    `import { quote, resolveCwd, resolveWorkspaceArg, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const cwd = resolveCwd(input.cwd, context);
  const lines = Math.max(1, Math.trunc(Number(input.lines ?? 10)));
  const target = resolveWorkspaceArg(String(input.path ?? ''), cwd, context);
  return run('head -n ' + lines + ' -- ' + quote(target), cwd);
}
`,
  ),
  shellTool(
    'shell_tail',
    'Print the last lines of a file (tail). Defaults to 10 lines.',
    {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File to read.' },
        lines: { type: 'number', description: 'Number of trailing lines to print (-n). Defaults to 10.' },
        ...CWD_PROP,
      },
      required: ['path'],
    },
    `import { quote, resolveCwd, resolveWorkspaceArg, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const cwd = resolveCwd(input.cwd, context);
  const lines = Math.max(1, Math.trunc(Number(input.lines ?? 10)));
  const target = resolveWorkspaceArg(String(input.path ?? ''), cwd, context);
  return run('tail -n ' + lines + ' -- ' + quote(target), cwd);
}
`,
  ),
  shellTool(
    'shell_grep',
    'Search for a pattern in files (grep -rn). Returns matching lines with file names and line numbers.',
    {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Pattern to search for (fixed string unless regex is true).' },
        path: { type: 'string', description: 'File or directory to search. Defaults to the working directory.' },
        ignoreCase: { type: 'boolean', description: 'Case-insensitive search (-i).' },
        regex: { type: 'boolean', description: 'Treat the pattern as an extended regex (-E) instead of a fixed string (-F).' },
        ...CWD_PROP,
      },
      required: ['pattern'],
    },
    `import { quote, resolveCwd, resolveWorkspaceArg, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const cwd = resolveCwd(input.cwd, context);
  const flags = 'rn' + (input.ignoreCase ? 'i' : '') + (input.regex ? 'E' : 'F');
  const target = typeof input.path === 'string' && input.path ? quote(resolveWorkspaceArg(input.path, cwd, context)) : '.';
  return run('grep -' + flags + ' -- ' + quote(String(input.pattern ?? '')) + ' ' + target, cwd);
}
`,
  ),
  shellTool(
    'shell_find',
    'Find files by name pattern (find -name). Searches recursively from a base path.',
    {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Glob name pattern, e.g. "*.ts".' },
        path: { type: 'string', description: 'Base directory. Defaults to the working directory.' },
        ...CWD_PROP,
      },
      required: ['name'],
    },
    `import { quote, resolveCwd, resolveWorkspaceArg, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const cwd = resolveCwd(input.cwd, context);
  const base = typeof input.path === 'string' && input.path ? quote(resolveWorkspaceArg(input.path, cwd, context)) : '.';
  return run('find ' + base + ' -name ' + quote(String(input.name ?? '')), cwd);
}
`,
  ),
  shellTool(
    'shell_wc',
    'Count lines, words, and bytes of a file (wc).',
    {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File to count.' },
        lines: { type: 'boolean', description: 'Count only lines (-l).' },
        ...CWD_PROP,
      },
      required: ['path'],
    },
    `import { quote, resolveCwd, resolveWorkspaceArg, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const cwd = resolveCwd(input.cwd, context);
  const target = resolveWorkspaceArg(String(input.path ?? ''), cwd, context);
  return run('wc' + (input.lines ? ' -l' : '') + ' ' + quote(target), cwd);
}
`,
  ),
  shellTool(
    'shell_which',
    'Locate a command on PATH (which). Returns the resolved path or a non-zero exit code if not found.',
    { type: 'object', properties: { command: { type: 'string', description: 'Command name to locate.' }, ...CWD_PROP }, required: ['command'] },
    `import { quote, resolveCwd, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return run('which ' + quote(String(input.command ?? '')), resolveCwd(input.cwd, context));
}
`,
  ),
  shellTool(
    'shell_echo',
    'Print text to stdout (echo). Useful to check variable expansion is avoided and for simple output.',
    { type: 'object', properties: { text: { type: 'string', description: 'Text to print verbatim.' }, ...CWD_PROP }, required: ['text'] },
    `import { quote, resolveCwd, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return run('echo ' + quote(String(input.text ?? '')), resolveCwd(input.cwd, context));
}
`,
  ),
];
