export type GitToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  source: string;
  readOnly?: boolean;
  seedVersion?: number;
};

export const GIT_SHARED = `import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, openSync, realpathSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

export type ToolContext = { projectRoot?: string | null };
export type GitResult = {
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
const MAX_TIMEOUT_MS = 120_000;
const SAFE_ENV_KEYS = ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'TZ', 'SSH_AUTH_SOCK', 'SSH_AGENT_PID', 'SYSTEMROOT'] as const;

function safeGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { GIT_TERMINAL_PROMPT: '0' };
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
    // Allow git to report ENOENT while enforcing lexical containment below.
  }
  const rel = relative(root, canonical);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Working directory is outside the workspace');
  return canonical;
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
      const candidate = join(tmpdir(), 'lilka-git-' + process.pid + '-' + Date.now() + '-' + randomBytes(4).toString('hex') + '.log');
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

export function runGit(cwd: string, args: string[], timeoutMs = MAX_TIMEOUT_MS): Promise<GitResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('git', args, {
      cwd,
      env: safeGitEnv(),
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

const SAFE_NAME = /^[a-zA-Z0-9._\\-/]+$/;

export function validateFilePaths(files: unknown): string[] {
  if (!Array.isArray(files) || files.length === 0) throw new Error('At least one file path is required');
  for (const file of files.map(String)) {
    if (!SAFE_NAME.test(file) || file.startsWith('-')) throw new Error('Invalid file path: ' + file + '. Only alphanumeric, underscore, hyphen, dot and forward slash allowed (cannot start with "-").');
    if (file.includes('..')) throw new Error('Path traversal not allowed: ' + file);
  }
  return files.map(String);
}

export function sanitizeBranchName(name: unknown): string {
  const value = String(name ?? '');
  if (!SAFE_NAME.test(value) || value.startsWith('-') || value.includes('..')) throw new Error('Invalid branch name: ' + value + '.');
  if (value.length > 100) throw new Error('Branch name too long (max 100 characters)');
  return value;
}

export function sanitizeRefspec(refspec: unknown): string {
  const value = String(refspec ?? '');
  if (value.startsWith('+') || value.startsWith('-') || value.includes('..') || !/^(?:HEAD|[a-zA-Z0-9._\\-/]+)(?::[a-zA-Z0-9._\\-/]+)?$/.test(value))
    throw new Error('Invalid or protected Git refspec: ' + value);
  if (value.length > 220) throw new Error('Git refspec too long');
  return value;
}

export function sanitizeCommitMessage(message: unknown): string {
  const value = String(message ?? '');
  if (value.length > 1000) throw new Error('Commit message too long (max 1000 characters)');
  return value;
}

export function sanitizeRemoteName(name: unknown): string {
  const value = String(name ?? '');
  if (!/^[a-zA-Z0-9._-]+$/.test(value) || value.startsWith('-') || value.includes('..')) throw new Error('Invalid remote name: ' + value);
  return value;
}
`;

const CWD = { cwd: { type: 'string' } };
const GIT_RETURN_CONTRACT =
  'Returns an object { output, exitCode, signal, timedOut, stderr?, truncated?, fullOutputPath? } (NOT a raw string; read res.output). stderr is included only when non-empty and distinct from output. Large outputs are head+tail truncated to 16 KiB with truncated: true and fullOutputPath pointing to the complete log.';
const gitDesc = (summary: string): string => `${summary}. ${GIT_RETURN_CONTRACT}`;

/** Source body for tools that only run a fixed git command. */
const simple = (args: string): string => `import { resolveCwd, runGit, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ${args});
}
`;

export const GIT_TOOL_SPECS: readonly GitToolSpec[] = [
  {
    slug: 'git_status',
    seedVersion: 4,
    description: gitDesc('Get current git repository status'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['status']"),
    readOnly: true,
  },
  {
    slug: 'git_add',
    seedVersion: 4,
    description: gitDesc('Stage files for commit'),
    parameters: { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, ...CWD }, required: ['files'] },
    source: `import { resolveCwd, runGit, validateFilePaths, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['add', '--', ...validateFilePaths(input.files)]);
}
`,
  },
  {
    slug: 'git_commit',
    seedVersion: 4,
    description: gitDesc('Create a git commit with a message'),
    parameters: { type: 'object', properties: { message: { type: 'string' }, ...CWD }, required: ['message'] },
    source: `import { resolveCwd, runGit, sanitizeCommitMessage, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['commit', '-m', sanitizeCommitMessage(input.message)]);
}
`,
  },
  {
    slug: 'git_log',
    seedVersion: 4,
    description: gitDesc('Show git commit history'),
    parameters: { type: 'object', properties: { limit: { type: 'number' }, ...CWD } },
    source: `import { resolveCwd, runGit, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const limit = Math.max(1, Math.trunc(Number(input.limit ?? 10)));
  return runGit(resolveCwd(input.cwd, context), ['log', '-n', String(limit), '--oneline']);
}
`,
    readOnly: true,
  },
  {
    slug: 'git_diff',
    seedVersion: 4,
    description: gitDesc('Show changes between commits or working tree, optionally scoped to specific file paths via paths or path'),
    parameters: {
      type: 'object',
      properties: {
        staged: { type: 'boolean', description: 'When true, show staged changes (--staged).' },
        paths: { type: 'array', items: { type: 'string' }, description: 'Optional list of file or directory paths to scope the diff.' },
        path: { type: 'string', description: 'Optional single file or directory path alias (equivalent to paths: [path]).' },
        ...CWD,
      },
    },
    source: `import { resolveCwd, runGit, validateFilePaths, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const args = input.staged === true ? ['diff', '--staged'] : ['diff'];
  const rawPaths: unknown[] = [];
  if (Array.isArray(input.paths)) rawPaths.push(...input.paths);
  if (typeof input.path === 'string' && input.path.trim()) rawPaths.push(input.path.trim());
  if (rawPaths.length > 0) args.push('--', ...validateFilePaths(rawPaths));
  return runGit(resolveCwd(input.cwd, context), args);
}
`,
    readOnly: true,
  },
  {
    slug: 'git_reset',
    seedVersion: 4,
    description: gitDesc('Reset current HEAD to the specified state (destructive)'),
    parameters: { type: 'object', properties: { mode: { type: 'string', enum: ['soft', 'mixed', 'hard'] }, commit: { type: 'string' }, ...CWD } },
    source: `import { resolveCwd, runGit, sanitizeRefspec, type ToolContext } from './_git';

const MODES = new Set(['soft', 'mixed', 'hard']);

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const mode = String(input.mode ?? 'mixed');
  if (!MODES.has(mode)) throw new Error('Invalid reset mode');
  const commit = input.commit === undefined ? 'HEAD' : sanitizeRefspec(input.commit);
  return runGit(resolveCwd(input.cwd, context), ['reset', '--' + mode, commit]);
}
`,
  },
  {
    slug: 'git_reset_hard',
    seedVersion: 4,
    description: gitDesc('Reset repository to last commit (destructive)'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['reset', '--hard']"),
  },
  {
    slug: 'git_branch_list',
    seedVersion: 4,
    description: gitDesc('List all branches'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['branch', '-a']"),
    readOnly: true,
  },
  {
    slug: 'git_branch_create',
    seedVersion: 4,
    description: gitDesc('Create a new branch'),
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['branch', sanitizeBranchName(input.name)]);
}
`,
  },
  {
    slug: 'git_branch_checkout',
    seedVersion: 4,
    description: gitDesc('Switch to a different branch'),
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['checkout', sanitizeBranchName(input.name)]);
}
`,
  },
  {
    slug: 'git_branch_delete',
    seedVersion: 4,
    description: gitDesc('Delete a branch (destructive)'),
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['branch', '-d', sanitizeBranchName(input.name)]);
}
`,
  },
  {
    slug: 'git_branch_merge',
    seedVersion: 4,
    description: gitDesc('Merge a branch into current branch'),
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['merge', sanitizeBranchName(input.name)]);
}
`,
  },
  {
    slug: 'git_push',
    seedVersion: 4,
    description: gitDesc('Push current branch to remote'),
    parameters: { type: 'object', properties: { remote: { type: 'string' }, branch: { type: 'string' }, ...CWD } },
    source: `import { resolveCwd, runGit, sanitizeRefspec, sanitizeRemoteName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  if (!input.branch) throw new Error('git_push requires an explicit branch or refspec; detached HEAD must use HEAD:<destination>.');
  return runGit(resolveCwd(input.cwd, context), ['push', sanitizeRemoteName(input.remote ?? 'origin'), sanitizeRefspec(input.branch)]);
}
`,
  },
  {
    slug: 'git_pull',
    seedVersion: 4,
    description: gitDesc('Pull remote changes into current branch'),
    parameters: { type: 'object', properties: { remote: { type: 'string' }, branch: { type: 'string' }, ...CWD } },
    source: `import { resolveCwd, runGit, sanitizeBranchName, sanitizeRemoteName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const remote = sanitizeRemoteName(input.remote ?? 'origin');
  const args = input.branch ? ['pull', remote, sanitizeBranchName(input.branch)] : ['pull', remote];
  return runGit(resolveCwd(input.cwd, context), args);
}
`,
  },
  {
    slug: 'git_fetch',
    seedVersion: 4,
    description: gitDesc('Download objects and refs from a remote repository'),
    parameters: { type: 'object', properties: { remote: { type: 'string' }, ...CWD } },
    source: `import { resolveCwd, runGit, sanitizeRemoteName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['fetch', sanitizeRemoteName(input.remote ?? 'origin')]);
}
`,
  },
  {
    slug: 'git_remote_list',
    seedVersion: 4,
    description: gitDesc('List all remotes'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['remote', '-v']"),
    readOnly: true,
  },
  {
    slug: 'git_clone',
    seedVersion: 4,
    description: gitDesc('Clone a git repository'),
    parameters: { type: 'object', properties: { repo: { type: 'string' }, path: { type: 'string' }, ...CWD }, required: ['repo'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const repo = String(input.repo ?? '');
  if (!repo.startsWith('http') && !repo.startsWith('git@')) throw new Error('Invalid repository URL');
  const args = input.path ? ['clone', repo, sanitizeBranchName(input.path)] : ['clone', repo];
  return runGit(resolveCwd(input.cwd, context), args);
}
`,
  },
  {
    slug: 'git_stash',
    seedVersion: 4,
    description: gitDesc('Save uncommitted changes and revert to last commit'),
    parameters: { type: 'object', properties: { message: { type: 'string' }, ...CWD } },
    source: `import { resolveCwd, runGit, sanitizeCommitMessage, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const args = input.message ? ['stash', 'push', '-m', sanitizeCommitMessage(input.message)] : ['stash', 'push'];
  return runGit(resolveCwd(input.cwd, context), args);
}
`,
  },
  {
    slug: 'git_stash_list',
    seedVersion: 4,
    description: gitDesc('List all stashes'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['stash', 'list']"),
    readOnly: true,
  },
  {
    slug: 'git_stash_pop',
    seedVersion: 4,
    description: gitDesc('Apply the last stash and remove it from the stash list (destructive)'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['stash', 'pop']"),
  },
  {
    slug: 'git_stash_apply',
    seedVersion: 4,
    description: gitDesc('Apply the last stash without removing it'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['stash', 'apply']"),
  },
  {
    slug: 'git_stash_drop',
    seedVersion: 4,
    description: gitDesc('Remove the last stash (destructive)'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['stash', 'drop']"),
  },
  {
    slug: 'git_tag_list',
    seedVersion: 4,
    description: gitDesc('List all tags'),
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['tag']"),
    readOnly: true,
  },
  {
    slug: 'git_tag_create',
    seedVersion: 4,
    description: gitDesc('Create a new tag'),
    parameters: { type: 'object', properties: { name: { type: 'string' }, message: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, sanitizeCommitMessage, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const name = sanitizeBranchName(input.name);
  const args = input.message ? ['tag', '-a', name, '-m', sanitizeCommitMessage(input.message)] : ['tag', name];
  return runGit(resolveCwd(input.cwd, context), args);
}
`,
  },
  {
    slug: 'git_tag_delete',
    seedVersion: 4,
    description: gitDesc('Delete a tag (destructive)'),
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['tag', '-d', sanitizeBranchName(input.name)]);
}
`,
  },
];
