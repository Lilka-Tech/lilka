export type ShellToolSpec = {
  slug: string;
  /** Tool group; defaults to `shell`. */
  pack?: string;
  /** Optional discovery tags (defaults to `['shell']`). */
  tags?: string[];
  /** Optional read-only flag for permission classification. */
  readOnly?: boolean;
  /** Optional timeout ceiling in milliseconds. */
  timeoutMs?: number;
  /** Optional seed version bump to refresh seeded copies in user homes. */
  seedVersion?: number;
  description: string;
  parameters: Record<string, unknown>;
  source: string;
};

export const SHELL_SHARED = `import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, realpathSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';

export type ToolContext = { projectRoot?: string | null };
export type CommandResult = {
  output: string;
  stderr?: string;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  truncated?: boolean;
  fullOutputPath?: string;
};

const MAX_COMBINED_RETURN_BYTES = 16 * 1024;
const MAX_STDERR_RETURN_BYTES = 3 * 1024;
const MAX_RUNAWAY_OUTPUT_BYTES = 10 * 1024 * 1024;
const EXIT_CLOSE_GRACE_MS = 250;
const KILL_CLOSE_GRACE_MS = 500;
const DEFAULT_TIMEOUT_MS = 300_000;
const MAX_TIMEOUT_MS = 1_800_000;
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

export function resolveShell(): string {
  if (process.platform === 'win32') return 'cmd.exe';
  const configured = process.env.SHELL?.trim();
  if (configured) return configured;
  return existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
}

function killProcessTree(child: ChildProcess): void {
  if (process.platform !== 'win32' && typeof child.pid === 'number' && child.pid > 0) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // Process group may already have exited.
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Process may already have exited.
  }
}

function jsonInnerBytes(text: string): number {
  return Buffer.byteLength(JSON.stringify(text), 'utf8') - 2;
}

function safeHeadSlice(text: string, end: number): string {
  const code = end > 0 ? text.charCodeAt(end - 1) : 0;
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? end - 1 : end);
}

function safeTailSlice(text: string, count: number): string {
  const start = Math.max(0, text.length - count);
  const code = start < text.length ? text.charCodeAt(start) : 0;
  return text.slice(code >= 0xdc00 && code <= 0xdfff ? start + 1 : start);
}

function sliceHeadByJsonBytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || text.length === 0) return '';
  if (jsonInnerBytes(text) <= maxBytes) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (jsonInnerBytes(safeHeadSlice(text, mid)) <= maxBytes) low = mid;
    else high = mid - 1;
  }
  return safeHeadSlice(text, low);
}

function sliceTailByJsonBytes(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || text.length === 0) return '';
  if (jsonInnerBytes(text) <= maxBytes) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (jsonInnerBytes(safeTailSlice(text, mid)) <= maxBytes) low = mid;
    else high = mid - 1;
  }
  return safeTailSlice(text, low);
}

type BoundedStreamCapture = {
  push: (text: string) => void;
  isTruncated: () => boolean;
  render: (fullOutputPath?: string, runawayKilled?: boolean) => string;
};

function createBoundedStream(maxJsonBytes: number): BoundedStreamCapture {
  const headBudget = Math.floor(maxJsonBytes * 0.55);
  const tailBudget = Math.floor(maxJsonBytes * 0.35);
  let totalBytes = 0;
  let truncated = false;
  let full = '';
  let head = '';
  let tailChunks: string[] = [];
  let tailApproxBytes = 0;

  const trimTail = () => {
    while (tailChunks.length > 1 && tailApproxBytes > tailBudget * 2) {
      const removed = tailChunks.shift() ?? '';
      tailApproxBytes -= Buffer.byteLength(removed, 'utf8');
    }
  };

  return {
    push(text: string) {
      if (!text) return;
      const chunkBytes = Buffer.byteLength(text, 'utf8');
      totalBytes += chunkBytes;
      if (!truncated) {
        full += text;
        if (jsonInnerBytes(full) > maxJsonBytes) {
          truncated = true;
          head = sliceHeadByJsonBytes(full, headBudget);
          const initialTail = sliceTailByJsonBytes(full, tailBudget);
          tailChunks = initialTail ? [initialTail] : [];
          tailApproxBytes = initialTail ? Buffer.byteLength(initialTail, 'utf8') : 0;
          full = '';
        }
        return;
      }
      if (chunkBytes > tailBudget * 2) {
        const sliced = sliceTailByJsonBytes(text, tailBudget);
        tailChunks = sliced ? [sliced] : [];
        tailApproxBytes = sliced ? Buffer.byteLength(sliced, 'utf8') : 0;
        return;
      }
      tailChunks.push(text);
      tailApproxBytes += chunkBytes;
      trimTail();
    },
    isTruncated: () => truncated,
    render(fullOutputPath?: string, runawayKilled?: boolean) {
      if (!truncated) return full;
      const detail = fullOutputPath ? '; full output saved to ' + fullOutputPath : '';
      const runawayNote = runawayKilled ? '; process terminated after exceeding 10 MiB runaway output limit' : '';
      const rawTail = tailChunks.join('');
      const initialTail = sliceTailByJsonBytes(rawTail, tailBudget);
      const keptBytes = Buffer.byteLength(head, 'utf8') + Buffer.byteLength(initialTail, 'utf8');
      const omittedBytes = Math.max(0, totalBytes - keptBytes);
      const marker =
        '\\n... [output truncated: ' +
        totalBytes +
        ' bytes total, ~' +
        omittedBytes +
        ' bytes omitted' +
        detail +
        runawayNote +
        '] ...\\n';
      const markerBytes = jsonInnerBytes(marker);
      if (markerBytes >= maxJsonBytes) return sliceHeadByJsonBytes(marker, maxJsonBytes);
      const remaining = maxJsonBytes - markerBytes;
      const finalHead = sliceHeadByJsonBytes(head, Math.floor(remaining * 0.58));
      const finalTail = sliceTailByJsonBytes(initialTail, remaining - jsonInnerBytes(finalHead));
      return finalHead + marker + finalTail;
    },
  };
}

type SpillWriter = {
  record: (chunk: Buffer) => void;
  activate: () => void;
  close: () => void;
  getPath: () => string | undefined;
};

function createSpillWriter(): SpillWriter {
  let fd: number | null = null;
  let path: string | undefined;
  let failed = false;
  let writtenBytes = 0;
  let prefixChunks: Buffer[] = [];

  const writeChunk = (chunk: Buffer) => {
    if (fd === null || writtenBytes >= MAX_RUNAWAY_OUTPUT_BYTES) return;
    const remaining = MAX_RUNAWAY_OUTPUT_BYTES - writtenBytes;
    const slice = chunk.byteLength <= remaining ? chunk : chunk.subarray(0, remaining);
    try {
      writeSync(fd, slice);
      writtenBytes += slice.byteLength;
    } catch {
      failed = true;
      try {
        closeSync(fd);
      } catch {
        // Ignore close error on failed spill.
      }
      fd = null;
    }
  };

  return {
    record(chunk: Buffer) {
      if (failed || chunk.byteLength === 0) return;
      if (fd !== null) {
        writeChunk(chunk);
        return;
      }
      prefixChunks.push(Buffer.from(chunk));
    },
    activate() {
      if (failed || fd !== null) return;
      const candidate = join(tmpdir(), 'lilka-shell-' + process.pid + '-' + Date.now() + '-' + randomBytes(4).toString('hex') + '.log');
      try {
        fd = openSync(candidate, 'w', 0o600);
        path = candidate;
        for (const prefix of prefixChunks) writeChunk(prefix);
      } catch {
        failed = true;
        path = undefined;
        fd = null;
      } finally {
        prefixChunks = [];
      }
    },
    close() {
      prefixChunks = [];
      if (fd === null) return;
      try {
        closeSync(fd);
      } catch {
        // Ignore close error.
      }
      fd = null;
    },
    getPath: () => (failed ? undefined : path),
  };
}

export function run(command: string, cwd: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<CommandResult> {
  return new Promise((resolvePromise, reject) => {
    const shell = resolveShell();
    const shellArgs = process.platform === 'win32' ? ['/c', command] : ['-c', command];
    const child = spawn(shell, shellArgs, {
      cwd,
      env: safeEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    const combined = createBoundedStream(MAX_COMBINED_RETURN_BYTES);
    const stderrBuf = createBoundedStream(MAX_STDERR_RETURN_BYTES);
    const spill = createSpillWriter();
    let hasStdout = false;
    let hasStderr = false;
    let totalRawBytes = 0;
    let timedOut = false;
    let runawayKilled = false;
    let settled = false;
    let exitedCode: number | null = null;
    let exitedSignal: string | null = null;
    let exitGraceTimer: ReturnType<typeof setTimeout> | undefined;
    let forceResolveTimer: ReturnType<typeof setTimeout> | undefined;

    const cleanupTimers = () => {
      clearTimeout(timer);
      if (exitGraceTimer) clearTimeout(exitGraceTimer);
      if (forceResolveTimer) clearTimeout(forceResolveTimer);
    };

    const finish = (exitCode: number | null, signal: string | null) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      spill.close();
      const includeSeparateStderr = hasStderr && hasStdout;
      const isTruncated = combined.isTruncated() || (includeSeparateStderr && stderrBuf.isTruncated()) || runawayKilled;
      const fullOutputPath = isTruncated ? spill.getPath() : undefined;
      const output = combined.render(fullOutputPath, runawayKilled);
      const stderrRendered = includeSeparateStderr ? stderrBuf.render(fullOutputPath, runawayKilled) : undefined;
      const stderrDiffers = Boolean(stderrRendered && stderrRendered !== output);
      resolvePromise({
        output,
        ...(stderrDiffers ? { stderr: stderrRendered } : {}),
        exitCode,
        signal,
        timedOut,
        ...(isTruncated ? { truncated: true, ...(fullOutputPath ? { fullOutputPath } : {}) } : {}),
      });
    };

    const terminateAndDestroy = () => {
      killProcessTree(child);
      child.stdout?.destroy();
      child.stderr?.destroy();
      if (!forceResolveTimer) {
        forceResolveTimer = setTimeout(() => finish(exitedCode, exitedSignal ?? 'SIGKILL'), KILL_CLOSE_GRACE_MS);
        forceResolveTimer.unref?.();
      }
    };

    const append = (chunk: Buffer, stream: 'stdout' | 'stderr') => {
      if (settled || runawayKilled) return;
      spill.record(chunk);
      const text = chunk.toString('utf8');
      combined.push(text);
      if (stream === 'stdout') {
        if (chunk.byteLength > 0) hasStdout = true;
      } else {
        if (chunk.byteLength > 0) hasStderr = true;
        stderrBuf.push(text);
      }
      if (combined.isTruncated() || (hasStdout && stderrBuf.isTruncated())) {
        spill.activate();
      }
      totalRawBytes += chunk.byteLength;
      if (totalRawBytes > MAX_RUNAWAY_OUTPUT_BYTES) {
        runawayKilled = true;
        spill.activate();
        terminateAndDestroy();
      }
    };

    child.stdout.on('data', (chunk: Buffer) => append(chunk, 'stdout'));
    child.stderr.on('data', (chunk: Buffer) => append(chunk, 'stderr'));

    const timer = setTimeout(() => {
      timedOut = true;
      terminateAndDestroy();
    }, Math.min(Math.max(timeoutMs, 1000), MAX_TIMEOUT_MS));

    child.on('exit', (code, signal) => {
      exitedCode = code;
      exitedSignal = signal ?? null;
      if (!settled && !exitGraceTimer) {
        exitGraceTimer = setTimeout(() => {
          child.stdout?.destroy();
          child.stderr?.destroy();
          finish(exitedCode, exitedSignal);
        }, EXIT_CLOSE_GRACE_MS);
        exitGraceTimer.unref?.();
      }
    });

    child.on('error', (error) => {
      cleanupTimers();
      spill.close();
      if (settled) return;
      settled = true;
      reject(error);
    });

    child.on('close', (exitCode, signal) => {
      finish(exitCode, signal ?? null);
    });
  });
}
`;

type ShellToolOptions = {
  pack?: string;
  tags?: string[];
  readOnly?: boolean;
  timeoutMs?: number;
  seedVersion?: number;
};

const SHELL_RETURN_CONTRACT =
  'Returns an object { output, exitCode, signal, timedOut, stderr?, truncated?, fullOutputPath? } (NOT a raw string; read res.output). stderr is included only when non-empty and distinct from output. Large outputs are head+tail truncated to 16 KiB with truncated: true and fullOutputPath pointing to the complete log.';

const shellTool = (slug: string, description: string, parameters: Record<string, unknown>, source: string, options?: ShellToolOptions): ShellToolSpec => ({
  ...(options ?? {}),
  slug,
  description,
  parameters,
  source,
});

const CWD_PROP = { cwd: { type: 'string', description: 'Working directory. Defaults to the current workspace path.' } };

export const SHELL_TOOL_SPECS: readonly ShellToolSpec[] = [
  shellTool(
    'run_shell',
    `Execute a shell command in the workspace. ${SHELL_RETURN_CONTRACT} Use for build/test commands, repository inspection, and CLI tools when no narrower tool exists. Prefer read-only commands before mutations and avoid destructive commands unless the user clearly asked for them.`,
    {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute exactly as written.' },
        cwd: { type: 'string', description: 'Working directory. Defaults to the current workspace path.' },
        timeoutMs: { type: 'number', description: 'Optional timeout in milliseconds (default 300000, max 1800000).' },
      },
      required: ['command'],
    },
    `import { resolveCwd, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const command = String(input.command ?? '');
  if (!command.trim()) throw new Error('Command is required');
  return run(command, resolveCwd(input.cwd, context), Number(input.timeoutMs ?? 300_000));
}
`,
    { pack: 'shell', tags: ['shell', 'system'], timeoutMs: 1_800_000, seedVersion: 5 },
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
    { pack: 'system', readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_print_work_directory',
    `Print the current working directory / current folder (pwd). Use this to confirm or report the current working directory the request is about. ${SHELL_RETURN_CONTRACT}`,
    { type: 'object', properties: { ...CWD_PROP }, required: [] },
    `import { resolveCwd, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return run('pwd', resolveCwd(input.cwd, context));
}
`,
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_ls',
    `List directory contents (ls). Optionally show a long listing and hidden entries. ${SHELL_RETURN_CONTRACT}`,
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
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_cat',
    `Print the contents of one or more files (cat). Prefer for small text files. ${SHELL_RETURN_CONTRACT}`,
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
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_head',
    `Print the first lines of a file (head). Defaults to 10 lines. ${SHELL_RETURN_CONTRACT}`,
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
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_tail',
    `Print the last lines of a file (tail). Defaults to 10 lines. ${SHELL_RETURN_CONTRACT}`,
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
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_grep',
    `Search for a pattern in files (grep -rn). ${SHELL_RETURN_CONTRACT}`,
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
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_find',
    `Find files by name pattern (find -name). Searches recursively from a base path. ${SHELL_RETURN_CONTRACT}`,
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
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_wc',
    `Count lines, words, and bytes of a file (wc). ${SHELL_RETURN_CONTRACT}`,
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
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_which',
    `Locate a command on PATH (which). ${SHELL_RETURN_CONTRACT}`,
    { type: 'object', properties: { command: { type: 'string', description: 'Command name to locate.' }, ...CWD_PROP }, required: ['command'] },
    `import { quote, resolveCwd, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return run('which ' + quote(String(input.command ?? '')), resolveCwd(input.cwd, context));
}
`,
    { readOnly: true, seedVersion: 5 },
  ),
  shellTool(
    'shell_echo',
    `Print text to stdout (echo). Useful to check variable expansion is avoided and for simple output. ${SHELL_RETURN_CONTRACT}`,
    { type: 'object', properties: { text: { type: 'string', description: 'Text to print verbatim.' }, ...CWD_PROP }, required: ['text'] },
    `import { quote, resolveCwd, run, type ToolContext } from './_shell';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return run('echo ' + quote(String(input.text ?? '')), resolveCwd(input.cwd, context));
}
`,
    { readOnly: true, seedVersion: 5 },
  ),
];
