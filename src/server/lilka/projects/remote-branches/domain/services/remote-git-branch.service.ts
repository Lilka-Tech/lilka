import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, opendir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { sanitizeGitBranchName } from '@/server/shared/helpers/git-branch.helper';
import { isValidGitRemoteUrl, normalizeGitRemoteUrlForComparison, readGitRemoteUrl, sanitizeGitRemoteUrl } from '@/server/shared/helpers/git-origin-url.helper';
import { inspectGitWorkspace, isHomeProjectPath } from '@/server/shared/helpers/git-workspace.helper';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import type {
  BranchFileStatus,
  BranchStatusInput,
  BranchStatusResult,
  ListBranchesInput,
  ListBranchesResult,
  PublishBranchInput,
  PublishBranchResult,
  RemoteGitBranchOwner,
  RemoteGitBranchOwnerKind,
  RemoteGitBranchScope,
  RemoteGitBranchSession,
  SyncBranchInput,
  SyncBranchResult,
  UseBranchInput,
  UseBranchResult,
  WorkspaceCommandResult,
  WorkspaceDeleteFileInput,
  WorkspaceEditFileInput,
  WorkspaceListFilesInput,
  WorkspaceReadFileInput,
  WorkspaceRunCommandInput,
  WorkspaceSearchCodeInput,
  WorkspaceWriteFileInput,
} from '../remote-git-branch.types';
import { RemoteGitBranchSessionStore } from './remote-git-branch-session.store';

const GIT_QUICK_TIMEOUT_MS = 15_000;
const GIT_NETWORK_TIMEOUT_MS = 120_000;
const GIT_MAX_BUFFER = 8 * 1024 * 1024;
const COMMAND_MAX_OUTPUT = 2_000_000;
const COMMAND_MAX_TIMEOUT_MS = 120_000;
const SKIP_DIR_NAMES = new Set(['.git', 'node_modules', '.hg', '.svn']);
const FILE_URL_PATTERN = /^file:\/\/\/[^\s]+$/i;

interface ResolvedRemoteTarget {
  remoteUrl: string;
  sanitizedRemoteUrl: string;
  repoLabel: string | null;
  defaultBranch: string | null;
}

export interface RemoteGitBranchServiceOptions {
  /** Override base directory for isolated session checkouts (primarily for tests). */
  sessionsRootDir?: string;
  /** Permit file:// remote URLs for local bare-repo tests. Disabled in production. */
  allowFileRemotes?: boolean;
}

const SAFE_SUBPROCESS_ENV_KEYS = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'TMPDIR',
  'TEMP',
  'TMP',
  'TZ',
  'TERM',
  'SSH_AUTH_SOCK',
  'SSH_AGENT_PID',
  'SYSTEMROOT',
  'COMSPEC',
  'PATHEXT',
] as const;

function gitEnv(): NodeJS.ProcessEnv {
  const sanitized: NodeJS.ProcessEnv = {
    GIT_TERMINAL_PROMPT: '0',
    LC_ALL: 'C',
  };
  for (const key of SAFE_SUBPROCESS_ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined) sanitized[key] = value;
  }
  return sanitized;
}

function normalizePosixRelative(value: string): string {
  return value.replaceAll('\\', '/');
}

function isInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function sanitizeOwnerSegment(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return createHash('sha256').update(value).digest('hex').slice(0, 16);
  }
  return cleaned;
}

function sanitizeBranchOrThrow(raw: string, fieldName = 'branch'): string {
  const trimmed = String(raw ?? '').trim();
  const sanitized = sanitizeGitBranchName(trimmed);
  if (!trimmed || sanitized !== trimmed) {
    throw new BadRequestException(`Invalid ${fieldName} name: "${trimmed}".`);
  }
  if (sanitized.length > 150) {
    throw new BadRequestException(`${fieldName} name too long (max 150 characters).`);
  }
  return sanitized;
}

function parsePorcelainStatus(output: string): BranchFileStatus[] {
  const files: BranchFileStatus[] = [];
  for (const line of output.split('\n')) {
    if (!line || line.length < 4) continue;
    const status = line.slice(0, 2).trim() || '?';
    const rawPath = line.slice(3).trim();
    const renamed = rawPath.includes(' -> ') ? rawPath.split(' -> ').pop()!.trim() : rawPath;
    files.push({ path: renamed.replace(/^"|"$/g, ''), status });
  }
  return files;
}

function isPartialCloneUnsupported(stderr: string): boolean {
  const lower = stderr.toLowerCase();
  return (
    lower.includes('filtering not recognized') ||
    lower.includes('does not support --filter') ||
    lower.includes('filter not supported') ||
    lower.includes('object filtering not enabled') ||
    lower.includes('uploadpack.allowfilter')
  );
}

@Injectable()
export class RemoteGitBranchService {
  private readonly ownerLocks = new Map<string, Promise<void>>();
  private readonly allowFileRemotes: boolean;
  private readonly sessionsRootOverride?: string;

  constructor(
    @InjectPinoLogger(RemoteGitBranchService.name)
    private readonly logger: PinoLogger,
    @InjectRepository(ProjectEntity)
    private readonly projects: Repository<ProjectEntity>,
    private readonly store: RemoteGitBranchSessionStore,
    @Optional() options?: RemoteGitBranchServiceOptions,
  ) {
    this.allowFileRemotes = options?.allowFileRemotes ?? process.env.LILKA_ALLOW_FILE_GIT_REMOTES === 'true';
    this.sessionsRootOverride = options?.sessionsRootDir;
  }

  resolveOwner(scope?: RemoteGitBranchScope | null): RemoteGitBranchOwner | null {
    const taskId = scope?.taskId?.trim();
    if (taskId) return { kind: 'task', id: taskId };
    const conversationId = scope?.conversationId?.trim();
    if (conversationId) return { kind: 'conversation', id: conversationId };
    return null;
  }

  async getActiveSession(scope?: RemoteGitBranchScope | null): Promise<RemoteGitBranchSession | null> {
    const owner = this.resolveOwner(scope);
    if (!owner) return null;
    const session = await this.store.get(owner);
    if (!session) return null;
    const exists = await this.pathExists(join(session.checkoutPath, '.git'));
    return exists ? session : null;
  }

  async getActiveSessionByOwner(kind: RemoteGitBranchOwnerKind, id: string): Promise<RemoteGitBranchSession | null> {
    const session = await this.store.get({ kind, id });
    if (!session) return null;
    const exists = await this.pathExists(join(session.checkoutPath, '.git'));
    return exists ? session : null;
  }

  async resolveActiveCheckoutPath(scope?: RemoteGitBranchScope | null): Promise<string | null> {
    const session = await this.getActiveSession(scope);
    return session?.checkoutPath ?? null;
  }

  async listBranches(scope: RemoteGitBranchScope | undefined, input: ListBranchesInput = {}): Promise<ListBranchesResult> {
    const target = await this.resolveRemoteTarget(scope, input.remoteUrl, input.repository);
    const [headsResult, symrefResult, active] = await Promise.all([
      this.execGit(['ls-remote', '--heads', target.remoteUrl], { timeout: GIT_NETWORK_TIMEOUT_MS }),
      this.execGit(['ls-remote', '--symref', target.remoteUrl, 'HEAD'], { timeout: GIT_NETWORK_TIMEOUT_MS }).catch(() => ({
        stdout: '',
        stderr: '',
        exitCode: 1,
      })),
      this.getActiveSession(scope),
    ]);
    if (headsResult.exitCode !== 0) {
      throw new BadRequestException(`Failed to list branches: ${this.sanitizeText(headsResult.stderr || headsResult.stdout, null)}`);
    }

    const branches = headsResult.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split(/\s+/)[1] ?? '')
      .filter((ref) => ref.startsWith('refs/heads/'))
      .map((ref) => ref.slice('refs/heads/'.length))
      .sort((a, b) => a.localeCompare(b));

    const defaultBranch = this.parseSymrefHead(symrefResult.stdout) ?? target.defaultBranch ?? branches[0] ?? null;

    return {
      repository: target.repoLabel,
      defaultBranch,
      branches,
      activeBranch: active?.branch ?? null,
    };
  }

  async useBranch(scope: RemoteGitBranchScope | undefined, input: UseBranchInput): Promise<UseBranchResult> {
    const owner = this.requireOwner(scope);
    const branch = sanitizeBranchOrThrow(input.branch, 'branch');
    const explicitBase = input.baseBranch?.trim() ? sanitizeBranchOrThrow(input.baseBranch, 'baseBranch') : null;

    return this.withOwnerLock(owner, async () => {
      const target = await this.resolveRemoteTarget(scope, input.remoteUrl, input.repository);
      const checkoutPath = this.checkoutPathFor(owner, target.remoteUrl);
      const existing = await this.store.get(owner);

      const alreadyCloned = await this.pathExists(join(checkoutPath, '.git'));
      if (alreadyCloned) {
        await this.ensureRemoteUrl(checkoutPath, target.remoteUrl);
        const currentBranch = await this.readCurrentBranch(checkoutPath);
        const dirtyFiles = await this.readDirtyFiles(checkoutPath);
        if (dirtyFiles.length > 0 && currentBranch !== branch) {
          if (input.reset !== true) {
            throw new BadRequestException(
              `DIRTY_CHECKOUT: Uncommitted changes exist on branch "${currentBranch}" (${dirtyFiles
                .slice(0, 10)
                .map((file) => file.path)
                .join(', ')}). Publish them with publish_branch or pass reset: true to discard before switching to "${branch}".`,
            );
          }
          await this.resetWorkingTree(checkoutPath);
        } else if (dirtyFiles.length > 0 && input.reset === true) {
          await this.resetWorkingTree(checkoutPath);
        }
        await this.gitOrThrow(checkoutPath, ['fetch', 'origin', '--prune'], GIT_NETWORK_TIMEOUT_MS);
      } else {
        await this.cloneIsolated(target.remoteUrl, checkoutPath);
      }

      const remoteBranchExists = await this.refExists(checkoutPath, `refs/remotes/origin/${branch}`);
      let created = false;
      let resolvedBaseBranch: string | null = explicitBase;

      if (remoteBranchExists) {
        const currentBranch = await this.readCurrentBranch(checkoutPath);
        if (alreadyCloned && currentBranch === branch && input.reset !== true) {
          // Stay on the branch and fast-forward if clean; never clobber unpushed local commits.
          const dirty = (await this.readDirtyFiles(checkoutPath)).length > 0;
          if (!dirty) {
            await this.execGit(['merge', '--ff-only', `origin/${branch}`], { cwd: checkoutPath, timeout: GIT_QUICK_TIMEOUT_MS }).catch(() => undefined);
          }
        } else {
          await this.gitOrThrow(checkoutPath, ['checkout', '-B', branch, `origin/${branch}`], GIT_QUICK_TIMEOUT_MS);
        }
        await this.execGit(['branch', `--set-upstream-to=origin/${branch}`, branch], { cwd: checkoutPath, timeout: GIT_QUICK_TIMEOUT_MS }).catch(
          () => undefined,
        );
      } else {
        created = true;
        const baseCandidate = explicitBase ?? (await this.detectDefaultRemoteBranch(checkoutPath, target.defaultBranch));
        resolvedBaseBranch = baseCandidate;
        if (baseCandidate) {
          const baseExists = await this.refExists(checkoutPath, `refs/remotes/origin/${baseCandidate}`);
          if (!baseExists) {
            throw new BadRequestException(`Base branch "${baseCandidate}" does not exist on origin.`);
          }
          await this.gitOrThrow(checkoutPath, ['checkout', '-B', branch, '--no-track', `origin/${baseCandidate}`], GIT_QUICK_TIMEOUT_MS);
        } else {
          // Completely empty repository (unborn HEAD)
          await this.gitOrThrow(checkoutPath, ['checkout', '--orphan', branch], GIT_QUICK_TIMEOUT_MS);
        }
      }

      const now = new Date().toISOString();
      const canonicalCheckout = await realpath(checkoutPath);
      const session: RemoteGitBranchSession = {
        ownerKind: owner.kind,
        ownerId: owner.id,
        projectId: scope?.projectId ?? existing?.projectId ?? null,
        remoteUrl: target.remoteUrl,
        sanitizedRemoteUrl: target.sanitizedRemoteUrl,
        remoteName: 'origin',
        branch,
        baseBranch: resolvedBaseBranch,
        checkoutPath: canonicalCheckout,
        repoLabel: target.repoLabel,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await this.store.upsert(session);

      const [headSha, dirtyFiles, aheadBehind] = await Promise.all([
        this.readHeadSha(canonicalCheckout),
        this.readDirtyFiles(canonicalCheckout),
        this.readAheadBehind(canonicalCheckout, branch),
      ]);

      this.logger.info(`Activated branch session owner=${owner.kind}:${owner.id} branch=${branch} created=${created} remote=${target.sanitizedRemoteUrl}`);

      return {
        branch,
        baseBranch: resolvedBaseBranch,
        repository: target.repoLabel,
        created,
        headSha,
        dirty: dirtyFiles.length > 0,
        ahead: aheadBehind.ahead,
        behind: aheadBehind.behind,
      };
    });
  }

  async getStatus(scope: RemoteGitBranchScope | undefined, input: BranchStatusInput = {}): Promise<BranchStatusResult> {
    const session = await this.getActiveSession(scope);
    if (!session) {
      return {
        active: false,
        branch: null,
        actualBranch: null,
        branchDrift: false,
        repository: null,
        headSha: null,
        dirty: false,
        files: [],
        ahead: 0,
        behind: 0,
      };
    }

    if (input.fetch === true) {
      await this.gitOrThrow(session.checkoutPath, ['fetch', session.remoteName, '--prune'], GIT_NETWORK_TIMEOUT_MS);
    }

    const [actualBranch, headSha, files, aheadBehind] = await Promise.all([
      this.readCurrentBranch(session.checkoutPath),
      this.readHeadSha(session.checkoutPath),
      this.readDirtyFiles(session.checkoutPath),
      this.readAheadBehind(session.checkoutPath, session.branch),
    ]);

    return {
      active: true,
      branch: session.branch,
      actualBranch,
      branchDrift: Boolean(actualBranch && actualBranch !== session.branch),
      repository: session.repoLabel,
      headSha,
      dirty: files.length > 0,
      files,
      ahead: aheadBehind.ahead,
      behind: aheadBehind.behind,
    };
  }

  async syncBranch(scope: RemoteGitBranchScope | undefined, input: SyncBranchInput = {}): Promise<SyncBranchResult> {
    const owner = this.requireOwner(scope);
    const strategy = input.strategy ?? 'ff-only';
    if (!['ff-only', 'rebase', 'merge'].includes(strategy)) {
      throw new BadRequestException(`Invalid sync strategy: "${strategy}". Expected "ff-only", "rebase", or "merge".`);
    }

    return this.withOwnerLock(owner, async () => {
      const session = await this.requireActiveSession(scope);
      await this.assertBranchAlignment(session);

      const sourceBranch = input.fromBranch?.trim() ? sanitizeBranchOrThrow(input.fromBranch, 'fromBranch') : session.branch;
      await this.gitOrThrow(session.checkoutPath, ['fetch', session.remoteName, '--prune'], GIT_NETWORK_TIMEOUT_MS);

      const targetRef = `${session.remoteName}/${sourceBranch}`;
      if (!(await this.refExists(session.checkoutPath, `refs/remotes/${targetRef}`))) {
        throw new BadRequestException(`Remote branch "${sourceBranch}" does not exist on ${session.remoteName}.`);
      }

      const beforeSha = await this.readHeadSha(session.checkoutPath);
      const args =
        strategy === 'ff-only' ? ['merge', '--ff-only', targetRef] : strategy === 'rebase' ? ['rebase', targetRef] : ['merge', '--no-edit', targetRef];
      const result = await this.execGit(args, { cwd: session.checkoutPath, timeout: GIT_QUICK_TIMEOUT_MS });
      const combined = this.sanitizeText(`${result.stdout}\n${result.stderr}`.trim(), session.checkoutPath);
      if (result.exitCode !== 0) {
        throw new BadRequestException(`Failed to sync branch "${session.branch}" from "${sourceBranch}" (${strategy}): ${combined}`);
      }

      const afterSha = await this.readHeadSha(session.checkoutPath);
      return {
        branch: session.branch,
        sourceBranch,
        strategy,
        headSha: afterSha,
        updated: beforeSha !== afterSha,
        output: combined || 'Already up to date.',
      };
    });
  }

  async publishBranch(scope: RemoteGitBranchScope | undefined, input: PublishBranchInput = {}): Promise<PublishBranchResult> {
    const owner = this.requireOwner(scope);
    return this.withOwnerLock(owner, async () => {
      const session = await this.requireActiveSession(scope);
      await this.assertBranchAlignment(session);

      const dirtyFiles = await this.readDirtyFiles(session.checkoutPath);
      const shouldCommit = input.commitChanges !== false;
      let committedFiles: string[] = [];

      if (dirtyFiles.length > 0 && shouldCommit) {
        const message = String(input.message ?? '').trim();
        if (!message) {
          throw new BadRequestException('A commit message is required when there are uncommitted changes to publish.');
        }
        if (message.length > 2000) {
          throw new BadRequestException('Commit message too long (max 2000 characters).');
        }

        if (Array.isArray(input.files) && input.files.length > 0) {
          const validatedPaths = await Promise.all(
            input.files.map(async (filePath) => {
              const resolved = await this.resolveRepoPathForWrite(session.checkoutPath, String(filePath));
              return normalizePosixRelative(relative(session.checkoutPath, resolved));
            }),
          );
          await this.gitOrThrow(session.checkoutPath, ['add', '--', ...validatedPaths], GIT_QUICK_TIMEOUT_MS);
        } else {
          await this.gitOrThrow(session.checkoutPath, ['add', '-A'], GIT_QUICK_TIMEOUT_MS);
        }

        const staged = await this.execGit(['diff', '--cached', '--name-only'], { cwd: session.checkoutPath, timeout: GIT_QUICK_TIMEOUT_MS });
        committedFiles = staged.stdout
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);

        if (committedFiles.length > 0) {
          const commitArgs = await this.withFallbackAuthorArgs(session.checkoutPath, ['commit', '-m', message]);
          await this.gitOrThrow(session.checkoutPath, commitArgs, GIT_QUICK_TIMEOUT_MS);
        }
      }

      const headSha = await this.readHeadSha(session.checkoutPath);
      if (!headSha) {
        throw new BadRequestException(`Branch "${session.branch}" has no commits to publish yet.`);
      }

      const refspec = `refs/heads/${session.branch}:refs/heads/${session.branch}`;
      const pushArgs = ['push', '-u', ...(input.forceWithLease === true ? ['--force-with-lease'] : []), session.remoteName, refspec];
      const pushResult = await this.execGit(pushArgs, { cwd: session.checkoutPath, timeout: GIT_NETWORK_TIMEOUT_MS });
      const pushOutput = this.sanitizeText(`${pushResult.stdout}\n${pushResult.stderr}`.trim(), session.checkoutPath);
      if (pushResult.exitCode !== 0) {
        throw new BadRequestException(`Failed to push branch "${session.branch}": ${pushOutput}`);
      }

      const alreadyUpToDate = committedFiles.length === 0 && pushOutput.toLowerCase().includes('everything up-to-date');

      this.logger.info(`Published branch owner=${owner.kind}:${owner.id} branch=${session.branch} sha=${headSha} files=${committedFiles.length}`);

      return {
        published: true,
        branch: session.branch,
        commitSha: headSha,
        committedFiles,
        alreadyUpToDate,
        output: pushOutput || `Pushed ${session.branch} (${headSha.slice(0, 8)}).`,
      };
    });
  }

  async readFile(scope: RemoteGitBranchScope | undefined, input: WorkspaceReadFileInput): Promise<string> {
    const session = await this.requireActiveSession(scope);
    const absolutePath = await this.resolveRepoPathForRead(session.checkoutPath, input.path);
    const content = await readFile(absolutePath, 'utf8');
    if (input.startLine === undefined && input.endLine === undefined) return content;

    const lines = content.split('\n');
    const start = input.startLine ?? 1;
    const end = input.endLine ?? lines.length;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
      throw new BadRequestException(`Invalid line range: startLine=${start}, endLine=${end}.`);
    }
    return lines.slice(start - 1, end).join('\n');
  }

  async writeFile(scope: RemoteGitBranchScope | undefined, input: WorkspaceWriteFileInput): Promise<string> {
    const session = await this.requireActiveSession(scope);
    const absolutePath = await this.resolveRepoPathForWrite(session.checkoutPath, input.path);
    await mkdir(dirname(absolutePath), { recursive: true });
    await writeFile(absolutePath, String(input.content ?? ''), {
      encoding: 'utf8',
      flag: input.createOnly === true ? 'wx' : 'w',
    });
    const relPath = normalizePosixRelative(relative(session.checkoutPath, absolutePath));
    return `Wrote ${relPath}`;
  }

  async editFile(scope: RemoteGitBranchScope | undefined, input: WorkspaceEditFileInput): Promise<string> {
    const session = await this.requireActiveSession(scope);
    const absolutePath = await this.resolveRepoPathForRead(session.checkoutPath, input.path);
    const relPath = normalizePosixRelative(relative(session.checkoutPath, absolutePath));
    const current = await readFile(absolutePath, 'utf8');

    if (typeof input.oldText === 'string') {
      if (!input.oldText) throw new BadRequestException('oldText cannot be empty.');
      if (typeof input.newText !== 'string') throw new BadRequestException('newText is required when using oldText.');
      const occurrences = current.split(input.oldText).length - 1;
      if (occurrences === 0) {
        throw new BadRequestException(`oldText was not found in ${relPath}.`);
      }
      if (occurrences > 1 && input.replaceAll !== true) {
        throw new BadRequestException(`oldText matched ${occurrences} locations in ${relPath}. Provide more surrounding context or pass replaceAll: true.`);
      }
      const next = input.replaceAll === true ? current.split(input.oldText).join(input.newText) : current.replace(input.oldText, input.newText);
      await writeFile(absolutePath, next, 'utf8');
      return `Updated ${relPath} (${input.replaceAll === true ? occurrences : 1} replacement${occurrences === 1 || !input.replaceAll ? '' : 's'})`;
    }

    if (input.startLine !== undefined && input.endLine !== undefined) {
      if (typeof input.content !== 'string') throw new BadRequestException('content is required when using startLine/endLine.');
      const lines = current.split('\n');
      if (
        !Number.isInteger(input.startLine) ||
        !Number.isInteger(input.endLine) ||
        input.startLine < 1 ||
        input.endLine < input.startLine ||
        input.startLine > lines.length
      ) {
        throw new BadRequestException(`Invalid line range: ${input.startLine}-${input.endLine} (file has ${lines.length} lines).`);
      }
      const next = [...lines.slice(0, input.startLine - 1), input.content, ...lines.slice(input.endLine)].join('\n');
      await writeFile(absolutePath, next, 'utf8');
      return `Updated lines ${input.startLine}-${input.endLine} in ${relPath}`;
    }

    throw new BadRequestException('Provide either { oldText, newText } or { startLine, endLine, content }.');
  }

  async deleteFile(scope: RemoteGitBranchScope | undefined, input: WorkspaceDeleteFileInput): Promise<string> {
    const session = await this.requireActiveSession(scope);
    const absolutePath = await this.resolveRepoPathForRead(session.checkoutPath, input.path);
    if (absolutePath === session.checkoutPath) {
      throw new BadRequestException('Cannot delete the repository root.');
    }
    const relPath = normalizePosixRelative(relative(session.checkoutPath, absolutePath));
    await rm(absolutePath, { recursive: false });
    return `Deleted ${relPath}`;
  }

  async listFiles(scope: RemoteGitBranchScope | undefined, input: WorkspaceListFilesInput = {}): Promise<string[]> {
    const session = await this.requireActiveSession(scope);
    const startDir = input.path?.trim() ? await this.resolveRepoPathForRead(session.checkoutPath, input.path) : session.checkoutPath;
    const recursive = input.recursive === true;
    const maxDepth = Math.max(1, Math.min(Math.trunc(Number(input.maxDepth ?? (recursive ? 4 : 1))), 8));
    const results: string[] = [];
    const maxEntries = 500;

    const walk = async (dir: string, depth: number): Promise<void> => {
      if (results.length >= maxEntries) return;
      const entries: Array<{ name: string; isDir: boolean }> = [];
      for await (const entry of await opendir(dir)) {
        if (SKIP_DIR_NAMES.has(entry.name)) continue;
        entries.push({ name: entry.name, isDir: entry.isDirectory() });
      }
      entries.sort((left, right) => {
        if (left.isDir !== right.isDir) return left.isDir ? -1 : 1;
        return left.name.localeCompare(right.name);
      });
      for (const entry of entries) {
        if (results.length >= maxEntries) break;
        const full = join(dir, entry.name);
        const rel = normalizePosixRelative(relative(session.checkoutPath, full));
        results.push(entry.isDir ? `${rel}/` : rel);
        if (entry.isDir && recursive && depth < maxDepth) {
          await walk(full, depth + 1);
        }
      }
    };

    await walk(startDir, 1);
    return results;
  }

  async searchCode(scope: RemoteGitBranchScope | undefined, input: WorkspaceSearchCodeInput): Promise<string> {
    const session = await this.requireActiveSession(scope);
    const query = String(input.query ?? '');
    if (!query) throw new BadRequestException('Search query cannot be empty.');
    const targetDir = input.path?.trim() ? await this.resolveRepoPathForRead(session.checkoutPath, input.path) : session.checkoutPath;
    const maxResults = Math.max(1, Math.min(Math.trunc(Number(input.maxResults ?? 100)), 500));

    const rgArgs = [
      '--line-number',
      '--no-heading',
      '--color=never',
      ...(input.ignoreCase ? ['-i'] : []),
      ...(input.regex ? [] : ['-F']),
      '--glob',
      '!.git',
      '--glob',
      '!node_modules',
      '--',
      query,
      relative(session.checkoutPath, targetDir) || '.',
    ];

    let stdout = '';
    try {
      const result = await ExecHelper.execFile('rg', rgArgs, {
        cwd: session.checkoutPath,
        timeout: GIT_QUICK_TIMEOUT_MS,
        maxBuffer: GIT_MAX_BUFFER,
      });
      if (result.exitCode === 0 || result.exitCode === 1) {
        stdout = result.stdout;
      } else {
        throw new Error(result.stderr || 'rg failed');
      }
    } catch {
      const grepFlags = `rnI${input.ignoreCase ? 'i' : ''}${input.regex ? 'E' : 'F'}`;
      const grepResult = await ExecHelper.execFile(
        'grep',
        [`-${grepFlags}`, '--exclude-dir=.git', '--exclude-dir=node_modules', '--', query, relative(session.checkoutPath, targetDir) || '.'],
        { cwd: session.checkoutPath, timeout: GIT_QUICK_TIMEOUT_MS, maxBuffer: GIT_MAX_BUFFER },
      );
      stdout = grepResult.stdout;
    }

    const lines = stdout
      .split('\n')
      .map((line) => line.replace(/^\.\//, '').trimEnd())
      .filter(Boolean);

    if (lines.length === 0) return `No matches for "${query}".`;
    const truncated = lines.length > maxResults;
    const body = lines.slice(0, maxResults).join('\n');
    return truncated ? `${body}\n... (${lines.length - maxResults} more matches truncated)` : body;
  }

  async runCommand(scope: RemoteGitBranchScope | undefined, input: WorkspaceRunCommandInput, abortSignal?: AbortSignal): Promise<WorkspaceCommandResult> {
    const session = await this.requireActiveSession(scope);
    const command = String(input.command ?? '');
    if (!command.trim()) throw new BadRequestException('Command is required.');
    const cwd = input.cwd?.trim() ? await this.resolveRepoPathForRead(session.checkoutPath, input.cwd) : session.checkoutPath;
    const timeoutMs = Math.min(Math.max(Number(input.timeoutMs ?? COMMAND_MAX_TIMEOUT_MS), 1000), COMMAND_MAX_TIMEOUT_MS);

    return new Promise((resolvePromise, reject) => {
      const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/zsh';
      const shellArgs = process.platform === 'win32' ? ['/c', command] : ['-lc', command];
      const child = spawn(shell, shellArgs, {
        cwd,
        env: gitEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      let timedOut = false;

      const append = (chunk: Buffer) => {
        output += chunk.toString('utf8');
        if (output.length > COMMAND_MAX_OUTPUT) child.kill('SIGKILL');
      };
      child.stdout.on('data', append);
      child.stderr.on('data', append);

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);

      const onAbort = () => child.kill('SIGTERM');
      abortSignal?.addEventListener('abort', onAbort, { once: true });

      child.on('error', (error) => {
        clearTimeout(timer);
        abortSignal?.removeEventListener('abort', onAbort);
        reject(error);
      });
      child.on('close', (exitCode, signal) => {
        clearTimeout(timer);
        abortSignal?.removeEventListener('abort', onAbort);
        resolvePromise({
          output: this.sanitizeText(output, session.checkoutPath),
          exitCode,
          signal: signal ?? null,
          timedOut,
        });
      });
    });
  }

  async cleanupOwner(kind: RemoteGitBranchOwnerKind, id: string): Promise<void> {
    const owner: RemoteGitBranchOwner = { kind, id };
    await this.withOwnerLock(owner, async () => {
      const removed = await this.store.delete(owner);
      const ownerDir = this.ownerDirectory(owner);
      if (removed || (await this.pathExists(ownerDir))) {
        await rm(ownerDir, { recursive: true, force: true }).catch((error) => {
          this.logger.warn(`Failed to clean remote branch checkout ${ownerDir}: ${error instanceof Error ? error.message : String(error)}`);
        });
      }
    });
  }

  private requireOwner(scope?: RemoteGitBranchScope | null): RemoteGitBranchOwner {
    const owner = this.resolveOwner(scope);
    if (!owner) {
      throw new BadRequestException('Branch workspace tools require an active conversation or task.');
    }
    return owner;
  }

  private async requireActiveSession(scope?: RemoteGitBranchScope | null): Promise<RemoteGitBranchSession> {
    const session = await this.getActiveSession(scope);
    if (!session) {
      throw new BadRequestException('No active branch selected yet. Call use_branch({ branch }) first to select or create the branch you want to work on.');
    }
    return session;
  }

  private async assertBranchAlignment(session: RemoteGitBranchSession): Promise<void> {
    const actualBranch = await this.readCurrentBranch(session.checkoutPath);
    if (actualBranch !== session.branch) {
      throw new BadRequestException(
        `BRANCH_MISMATCH: Expected active branch "${session.branch}", but repository HEAD is currently on "${actualBranch || 'detached HEAD'}". Call use_branch({ branch: "${session.branch}" }) or switch back before syncing or publishing.`,
      );
    }
  }

  private sessionsRoot(): string {
    if (this.sessionsRootOverride) return resolve(this.sessionsRootOverride);
    return join(resolveLilkaDataDirectory(), 'remote-git-sessions');
  }

  private ownerDirectory(owner: RemoteGitBranchOwner): string {
    return join(this.sessionsRoot(), `${owner.kind}-${sanitizeOwnerSegment(owner.id)}`);
  }

  private checkoutPathFor(owner: RemoteGitBranchOwner, remoteUrl: string): string {
    const repoHash = createHash('sha256').update(normalizeGitRemoteUrlForComparison(remoteUrl)).digest('hex').slice(0, 12);
    return join(this.ownerDirectory(owner), repoHash);
  }

  private assertAllowedRemoteUrl(url: string): string {
    const trimmed = url.trim();
    if (isValidGitRemoteUrl(trimmed)) return trimmed;
    if (this.allowFileRemotes && FILE_URL_PATTERN.test(trimmed)) return trimmed;
    throw new BadRequestException(`Invalid Git remote URL: "${sanitizeGitRemoteUrl(trimmed)}".`);
  }

  private async resolveRemoteTarget(
    scope: RemoteGitBranchScope | undefined,
    explicitRemoteUrl?: string,
    repositoryFilter?: string,
  ): Promise<ResolvedRemoteTarget> {
    if (explicitRemoteUrl?.trim()) {
      const valid = this.assertAllowedRemoteUrl(explicitRemoteUrl);
      const sanitized = sanitizeGitRemoteUrl(valid);
      return {
        remoteUrl: valid,
        sanitizedRemoteUrl: sanitized,
        repoLabel: basename(sanitized).replace(/\.git$/i, '') || null,
        defaultBranch: null,
      };
    }

    const projectId = scope?.projectId?.trim();
    if (!projectId) {
      throw new BadRequestException('No project context or remoteUrl provided.');
    }

    const project = await this.projects.findOneBy({ id: projectId });
    if (!project) {
      throw new BadRequestException(`Project not found: ${projectId}`);
    }

    const origins = (project.gitOrigins ?? []).filter((origin) => Boolean(origin.remoteUrl?.trim()));
    if (origins.length > 0) {
      const matched = this.pickOrigin(origins, repositoryFilter);
      const valid = this.assertAllowedRemoteUrl(matched.remoteUrl);
      return {
        remoteUrl: valid,
        sanitizedRemoteUrl: sanitizeGitRemoteUrl(valid),
        repoLabel: matched.name || matched.repositoryRelativePath || null,
        defaultBranch: matched.defaultBranch ?? null,
      };
    }

    if (project.localFolderPath?.trim() && !isHomeProjectPath(project.localFolderPath)) {
      const localRoot = await realpath(project.localFolderPath.trim()).catch(() => null);
      if (localRoot) {
        const inspection = await inspectGitWorkspace(localRoot, { fresh: true });
        const discovered: Array<{ name: string; relativePath: string; remoteUrl: string }> = [];
        for (const repoPath of inspection.repositories) {
          const remoteUrl = await readGitRemoteUrl(repoPath, 'origin');
          if (!remoteUrl) continue;
          const rel = normalizePosixRelative(relative(inspection.root, repoPath)) || '.';
          discovered.push({
            name: rel === '.' ? basename(repoPath) : rel,
            relativePath: rel,
            remoteUrl,
          });
        }
        if (discovered.length > 0) {
          const picked = this.pickDiscoveredRepository(discovered, repositoryFilter);
          const valid = this.assertAllowedRemoteUrl(picked.remoteUrl);
          return {
            remoteUrl: valid,
            sanitizedRemoteUrl: sanitizeGitRemoteUrl(valid),
            repoLabel: picked.name,
            defaultBranch: null,
          };
        }
      }
    }

    throw new BadRequestException('No Git remote found for this project. Configure a Git origin on the project or pass remoteUrl explicitly to use_branch.');
  }

  private pickOrigin<T extends { ref: string; name: string; repositoryRelativePath?: string | null }>(origins: T[], filter?: string): T {
    const query = filter?.trim();
    if (!query) {
      if (origins.length === 1) return origins[0];
      const names = origins.map((origin) => origin.repositoryRelativePath || origin.name).join(', ');
      throw new BadRequestException(`Multiple Git repositories exist in this project (${names}). Specify "repository" to choose one.`);
    }
    const lower = query.toLowerCase();
    const match = origins.find(
      (origin) => origin.ref === query || origin.name.toLowerCase() === lower || (origin.repositoryRelativePath ?? '').toLowerCase() === lower,
    );
    if (!match) {
      const names = origins.map((origin) => origin.repositoryRelativePath || origin.name).join(', ');
      throw new BadRequestException(`Repository "${query}" was not found. Available repositories: ${names}.`);
    }
    return match;
  }

  private pickDiscoveredRepository<T extends { name: string; relativePath: string }>(repos: T[], filter?: string): T {
    const query = filter?.trim();
    if (!query) {
      if (repos.length === 1) return repos[0];
      const names = repos.map((repo) => repo.relativePath || repo.name).join(', ');
      throw new BadRequestException(`Multiple Git repositories exist in this project (${names}). Specify "repository" to choose one.`);
    }
    const lower = query.toLowerCase();
    const match = repos.find((repo) => repo.name.toLowerCase() === lower || repo.relativePath.toLowerCase() === lower);
    if (!match) {
      const names = repos.map((repo) => repo.relativePath || repo.name).join(', ');
      throw new BadRequestException(`Repository "${query}" was not found. Available repositories: ${names}.`);
    }
    return match;
  }

  private async cloneIsolated(remoteUrl: string, destinationPath: string): Promise<void> {
    await mkdir(dirname(destinationPath), { recursive: true });
    await rm(destinationPath, { recursive: true, force: true });

    const partial = await this.execGit(['clone', '--filter=blob:none', '--no-checkout', remoteUrl, destinationPath], {
      timeout: GIT_NETWORK_TIMEOUT_MS,
    });
    if (partial.exitCode === 0) return;

    if (isPartialCloneUnsupported(partial.stderr)) {
      await rm(destinationPath, { recursive: true, force: true });
      const standard = await this.execGit(['clone', '--no-checkout', remoteUrl, destinationPath], {
        timeout: GIT_NETWORK_TIMEOUT_MS,
      });
      if (standard.exitCode === 0) return;
      throw new BadRequestException(`Failed to clone repository: ${this.sanitizeText(standard.stderr || standard.stdout, destinationPath)}`);
    }

    throw new BadRequestException(`Failed to clone repository: ${this.sanitizeText(partial.stderr || partial.stdout, destinationPath)}`);
  }

  private async ensureRemoteUrl(cwd: string, expectedUrl: string): Promise<void> {
    const current = await readGitRemoteUrl(cwd, 'origin');
    if (current !== expectedUrl) {
      await this.gitOrThrow(cwd, ['remote', 'set-url', 'origin', expectedUrl], GIT_QUICK_TIMEOUT_MS);
    }
  }

  private async detectDefaultRemoteBranch(cwd: string, fallback: string | null): Promise<string | null> {
    const symref = await this.execGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
    if (symref.exitCode === 0) {
      const trimmed = symref.stdout.trim();
      if (trimmed.startsWith('origin/')) return trimmed.slice('origin/'.length);
    }
    if (fallback && (await this.refExists(cwd, `refs/remotes/origin/${fallback}`))) return fallback;
    for (const candidate of ['main', 'master']) {
      if (await this.refExists(cwd, `refs/remotes/origin/${candidate}`)) return candidate;
    }
    const refs = await this.execGit(['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
    const first = refs.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && line !== 'origin/HEAD' && line.startsWith('origin/'))[0];
    return first ? first.slice('origin/'.length) : null;
  }

  private parseSymrefHead(stdout: string): string | null {
    for (const line of stdout.split('\n')) {
      const match = /^ref:\s+refs\/heads\/([^\s]+)\s+HEAD$/.exec(line.trim());
      if (match?.[1]) return match[1];
    }
    return null;
  }

  private async refExists(cwd: string, fullRef: string): Promise<boolean> {
    const result = await this.execGit(['show-ref', '--verify', '--quiet', fullRef], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
    return result.exitCode === 0;
  }

  private async readCurrentBranch(cwd: string): Promise<string | null> {
    const result = await this.execGit(['symbolic-ref', '--short', 'HEAD'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
    if (result.exitCode === 0 && result.stdout.trim()) return result.stdout.trim();
    return null;
  }

  private async readHeadSha(cwd: string): Promise<string | null> {
    const result = await this.execGit(['rev-parse', '--verify', 'HEAD'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
    if (result.exitCode === 0 && result.stdout.trim()) return result.stdout.trim();
    return null;
  }

  private async readDirtyFiles(cwd: string): Promise<BranchFileStatus[]> {
    const result = await this.execGit(['status', '--porcelain=v1', '--untracked-files=all'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
    if (result.exitCode !== 0) return [];
    return parsePorcelainStatus(result.stdout);
  }

  private async readAheadBehind(cwd: string, branch: string): Promise<{ ahead: number; behind: number }> {
    const remoteRef = `refs/remotes/origin/${branch}`;
    if (!(await this.refExists(cwd, remoteRef))) {
      const count = await this.execGit(['rev-list', '--count', 'HEAD'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
      return { ahead: count.exitCode === 0 ? Number.parseInt(count.stdout.trim(), 10) || 0 : 0, behind: 0 };
    }
    const result = await this.execGit(['rev-list', '--left-right', '--count', `${remoteRef}...HEAD`], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
    if (result.exitCode !== 0) return { ahead: 0, behind: 0 };
    const [behindRaw, aheadRaw] = result.stdout.trim().split(/\s+/);
    return {
      ahead: Number.parseInt(aheadRaw ?? '0', 10) || 0,
      behind: Number.parseInt(behindRaw ?? '0', 10) || 0,
    };
  }

  private async resetWorkingTree(cwd: string): Promise<void> {
    await this.execGit(['reset', '--hard'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
    await this.execGit(['clean', '-fd'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS });
  }

  private async withFallbackAuthorArgs(cwd: string, args: string[]): Promise<string[]> {
    const [nameResult, emailResult] = await Promise.all([
      this.execGit(['config', 'user.name'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS }),
      this.execGit(['config', 'user.email'], { cwd, timeout: GIT_QUICK_TIMEOUT_MS }),
    ]);
    const prefix: string[] = [];
    if (!nameResult.stdout.trim()) prefix.push('-c', 'user.name=Lilka Agent');
    if (!emailResult.stdout.trim()) prefix.push('-c', 'user.email=agent@lilka.local');
    return [...prefix, ...args];
  }

  private async resolveRepoPathForRead(root: string, rawPath: string): Promise<string> {
    const trimmed = String(rawPath ?? '').trim();
    if (!trimmed) throw new BadRequestException('Path is required.');
    const canonicalRoot = await realpath(root);
    const candidate = isAbsolute(trimmed) ? resolve(trimmed) : resolve(canonicalRoot, trimmed);
    const canonicalTarget = await realpath(candidate).catch((error: unknown) => {
      throw new BadRequestException(`Path not found: "${trimmed}" (${error instanceof Error ? error.message : String(error)}).`);
    });
    if (!isInsideRoot(canonicalRoot, canonicalTarget)) {
      throw new BadRequestException(`Path "${trimmed}" is outside the repository root.`);
    }
    return canonicalTarget;
  }

  private async resolveRepoPathForWrite(root: string, rawPath: string): Promise<string> {
    const trimmed = String(rawPath ?? '').trim();
    if (!trimmed) throw new BadRequestException('Path is required.');
    const canonicalRoot = await realpath(root);
    const candidate = isAbsolute(trimmed) ? resolve(trimmed) : resolve(canonicalRoot, trimmed);
    if (!isInsideRoot(canonicalRoot, candidate)) {
      throw new BadRequestException(`Path "${trimmed}" is outside the repository root.`);
    }
    // Check nearest existing ancestor via realpath to defeat symlink escapes.
    let ancestor = candidate;
    while (!(await this.pathExists(ancestor))) {
      const parent = dirname(ancestor);
      if (parent === ancestor) break;
      ancestor = parent;
    }
    const canonicalAncestor = await realpath(ancestor);
    const resolvedTarget = resolve(canonicalAncestor, relative(ancestor, candidate));
    if (!isInsideRoot(canonicalRoot, resolvedTarget)) {
      throw new BadRequestException(`Path "${trimmed}" escapes the repository root.`);
    }
    // Block modifying .git internals directly via file tools.
    const rel = normalizePosixRelative(relative(canonicalRoot, resolvedTarget));
    if (rel === '.git' || rel.startsWith('.git/')) {
      throw new BadRequestException('Direct modification of .git internals is not allowed.');
    }
    return resolvedTarget;
  }

  private sanitizeText(text: string, checkoutPath: string | null): string {
    let cleaned = text.replace(/https?:\/\/[^/\s@]+@/gi, 'https://');
    if (checkoutPath) {
      cleaned = cleaned.split(`${checkoutPath}/`).join('').split(checkoutPath).join('.');
    }
    return cleaned;
  }

  private async execGit(args: string[], options: { cwd?: string; timeout?: number } = {}) {
    return ExecHelper.execFile('git', args, {
      cwd: options.cwd,
      env: gitEnv(),
      timeout: options.timeout ?? GIT_QUICK_TIMEOUT_MS,
      maxBuffer: GIT_MAX_BUFFER,
    });
  }

  private async gitOrThrow(cwd: string, args: string[], timeout: number): Promise<string> {
    const result = await this.execGit(args, { cwd, timeout });
    if (result.exitCode !== 0) {
      const message = this.sanitizeText((result.stderr || result.stdout || `git ${args[0]} failed`).trim(), cwd);
      throw new BadRequestException(message);
    }
    return result.stdout;
  }

  private async pathExists(target: string): Promise<boolean> {
    try {
      await access(target);
      return true;
    } catch {
      return false;
    }
  }

  private async withOwnerLock<T>(owner: RemoteGitBranchOwner, task: () => Promise<T>): Promise<T> {
    const key = `${owner.kind}:${owner.id}`;
    const previous = this.ownerLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolveLock) => {
      release = resolveLock;
    });
    const tail = previous.then(() => current);
    this.ownerLocks.set(key, tail);
    await previous;
    try {
      return await task();
    } finally {
      release();
      if (this.ownerLocks.get(key) === tail) {
        this.ownerLocks.delete(key);
      }
    }
  }
}
