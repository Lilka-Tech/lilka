export type GitToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  source: string;
  readOnly?: boolean;
};

export const GIT_SHARED = `import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

export type ToolContext = { projectRoot?: string | null };
export type GitResult = { output: string; exitCode: number | null; signal: string | null; timedOut: boolean };

const MAX_OUTPUT = 2_000_000;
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

export function runGit(cwd: string, args: string[], timeoutMs = MAX_TIMEOUT_MS): Promise<GitResult> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('git', args, { cwd, env: safeGitEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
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

/** Source body for tools that only run a fixed git command. */
const simple = (args: string): string => `import { resolveCwd, runGit, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ${args});
}
`;

export const GIT_TOOL_SPECS: readonly GitToolSpec[] = [
  {
    slug: 'git_status',
    description: 'Get current git repository status',
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['status']"),
    readOnly: true,
  },
  {
    slug: 'git_add',
    description: 'Stage files for commit',
    parameters: { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, ...CWD }, required: ['files'] },
    source: `import { resolveCwd, runGit, validateFilePaths, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['add', '--', ...validateFilePaths(input.files)]);
}
`,
  },
  {
    slug: 'git_commit',
    description: 'Create a git commit with a message',
    parameters: { type: 'object', properties: { message: { type: 'string' }, ...CWD }, required: ['message'] },
    source: `import { resolveCwd, runGit, sanitizeCommitMessage, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['commit', '-m', sanitizeCommitMessage(input.message)]);
}
`,
  },
  {
    slug: 'git_log',
    description: 'Show git commit history',
    parameters: { type: 'object', properties: { limit: { type: 'number' }, ...CWD } },
    source: `import { resolveCwd, runGit, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  const limit = Math.max(1, Math.trunc(Number(input.limit ?? 10)));
  return runGit(resolveCwd(input.cwd, context), ['log', '-n', String(limit), '--oneline']);
}
`,
  },
  {
    slug: 'git_diff',
    description: 'Show changes between commits or working tree',
    parameters: { type: 'object', properties: { staged: { type: 'boolean' }, ...CWD } },
    source: `import { resolveCwd, runGit, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), input.staged === true ? ['diff', '--staged'] : ['diff']);
}
`,
  },
  {
    slug: 'git_reset',
    description: 'Reset current HEAD to the specified state (destructive)',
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
    description: 'Reset repository to last commit (destructive)',
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['reset', '--hard']"),
  },
  {
    slug: 'git_branch_list',
    description: 'List all branches',
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['branch', '-a']"),
    readOnly: true,
  },
  {
    slug: 'git_branch_create',
    description: 'Create a new branch',
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['branch', sanitizeBranchName(input.name)]);
}
`,
  },
  {
    slug: 'git_branch_checkout',
    description: 'Switch to a different branch',
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['checkout', sanitizeBranchName(input.name)]);
}
`,
  },
  {
    slug: 'git_branch_delete',
    description: 'Delete a branch (destructive)',
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['branch', '-d', sanitizeBranchName(input.name)]);
}
`,
  },
  {
    slug: 'git_branch_merge',
    description: 'Merge a branch into current branch',
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['merge', sanitizeBranchName(input.name)]);
}
`,
  },
  {
    slug: 'git_push',
    description: 'Push current branch to remote',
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
    description: 'Pull remote changes into current branch',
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
    description: 'Download objects and refs from a remote repository',
    parameters: { type: 'object', properties: { remote: { type: 'string' }, ...CWD } },
    source: `import { resolveCwd, runGit, sanitizeRemoteName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['fetch', sanitizeRemoteName(input.remote ?? 'origin')]);
}
`,
  },
  {
    slug: 'git_remote_list',
    description: 'List all remotes',
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['remote', '-v']"),
    readOnly: true,
  },
  {
    slug: 'git_clone',
    description: 'Clone a git repository',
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
    description: 'Save uncommitted changes and revert to last commit',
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
    description: 'List all stashes',
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['stash', 'list']"),
    readOnly: true,
  },
  {
    slug: 'git_stash_pop',
    description: 'Apply the last stash and remove it from the stash list (destructive)',
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['stash', 'pop']"),
  },
  {
    slug: 'git_stash_apply',
    description: 'Apply the last stash without removing it',
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['stash', 'apply']"),
  },
  {
    slug: 'git_stash_drop',
    description: 'Remove the last stash (destructive)',
    parameters: { type: 'object', properties: { ...CWD } },
    source: simple("['stash', 'drop']"),
  },
  { slug: 'git_tag_list', description: 'List all tags', parameters: { type: 'object', properties: { ...CWD } }, source: simple("['tag']"), readOnly: true },
  {
    slug: 'git_tag_create',
    description: 'Create a new tag',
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
    description: 'Delete a tag (destructive)',
    parameters: { type: 'object', properties: { name: { type: 'string' }, ...CWD }, required: ['name'] },
    source: `import { resolveCwd, runGit, sanitizeBranchName, type ToolContext } from './_git';

export default async function execute(input: Record<string, unknown>, context: ToolContext) {
  return runGit(resolveCwd(input.cwd, context), ['tag', '-d', sanitizeBranchName(input.name)]);
}
`,
  },
];
