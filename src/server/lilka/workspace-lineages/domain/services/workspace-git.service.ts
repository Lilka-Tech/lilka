import { access, mkdir, mkdtemp, realpath, rename, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { BashExecutionPort } from '@/server/lilka/tools/domain/contracts/bash-execution.port';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

const BASH_DEFAULT_TIMEOUT = 30_000;
const CHECKPOINT_MAX_FILES = 500;
const CHECKPOINT_MAX_FILE_BYTES = 2 * 1024 * 1024;
const SENSITIVE_PATH =
  /(^|\/)(\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|credentials(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|.*\.(?:pem|key|p12|pfx))$/i;

export class WorkspaceGitConcurrentRefUpdateError extends Error {
  constructor(branch: string) {
    super(`Destination branch "${branch}" moved concurrently.`);
    this.name = 'WorkspaceGitConcurrentRefUpdateError';
  }
}

@Injectable()
export class WorkspaceGitService {
  private readonly workspacesRoot = join(process.env.LILKA_HOME?.trim() || join(homedir(), '.lilka'), 'workspaces');
  private readonly promotionsRoot = join(process.env.LILKA_HOME?.trim() || join(homedir(), '.lilka'), 'workspace-promotions');

  constructor(
    private readonly bash: BashExecutionPort,
    @InjectPinoLogger(WorkspaceGitService.name)
    private readonly logger: PinoLogger,
  ) {}

  async resolveCommit(repositoryPath: string, ref = 'HEAD'): Promise<string> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, ref })}`);
    const result = (await this.bash.runBashWithArgs('git', ['rev-parse', '--verify', `${ref}^{commit}`], undefined, undefined, repositoryPath)).trim();
    this.logger.debug(`completed sha="${result}"`);
    return result;
  }

  async assertProductBranchName(repositoryPath: string, branch: string): Promise<void> {
    if (branch.startsWith('lilka/')) throw new Error('Branches under lilka/ are reserved for managed technical worktrees.');
    await this.bash.runBashWithArgs('git', ['check-ref-format', '--branch', branch], undefined, undefined, repositoryPath);
  }

  async pathExistsAtRef(repositoryPath: string, ref: string, path: string): Promise<boolean> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, ref, path })}`);
    try {
      await this.bash.runBashWithArgs('git', ['cat-file', '-e', `${ref}:${path}`], undefined, undefined, repositoryPath);
      this.logger.debug('completed exists=true');
      return true;
    } catch {
      this.logger.debug('completed exists=false');
      return false;
    }
  }

  async pathExistsOnDisk(repositoryPath: string, path: string): Promise<boolean> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, path })}`);
    try {
      await access(join(repositoryPath, path));
      this.logger.debug('completed exists=true');
      return true;
    } catch {
      this.logger.debug('completed exists=false');
      return false;
    }
  }

  async materializePathsAtRef(repositoryPath: string, ref: string, paths: string[]): Promise<void> {
    const normalized = [...new Set(paths.map((path) => path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')).filter(Boolean))];
    if (!normalized.length) return;
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, ref, paths: normalized })}`);
    await this.resolveCommit(repositoryPath, ref);
    await this.bash.runBashWithArgs('git', ['checkout', ref, '--', ...normalized], undefined, undefined, repositoryPath);
    this.logger.debug('completed');
  }

  async currentBranch(repositoryPath: string): Promise<string> {
    this.logger.debug(`input=repositoryPath="${repositoryPath}"`);
    const result = (await this.bash.runBashWithArgs('git', ['branch', '--show-current'], undefined, undefined, repositoryPath)).trim();
    this.logger.debug(`completed branch="${result}"`);
    return result;
  }

  async createConversationWorktree(repositoryPath: string, conversationId: string, baseSha: string): Promise<{ path: string; branch: string }> {
    const branch = `lilka/conversation-${conversationId.slice(0, 8)}`;
    const path = join(this.workspacesRoot, conversationId);
    await mkdir(dirname(path), { recursive: true });

    const registered = await this.registeredWorktreeBranch(repositoryPath, path);
    if (registered) {
      if (registered !== branch) throw new Error(`Conversation worktree ${path} is registered for unexpected branch ${registered}.`);
      try {
        await stat(path);
        return { path, branch };
      } catch {
        await this.bash.runBashWithArgs('git', ['worktree', 'prune'], undefined, undefined, repositoryPath);
      }
    }

    try {
      await stat(path);
      const quarantinePath = `${path}.orphan-${Date.now()}`;
      await rename(path, quarantinePath);
      this.logger.warn(`Unregistered workspace path was preserved at "${quarantinePath}" before repair.`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }

    try {
      await this.bash.runBashWithArgs('git', ['worktree', 'add', path, '-b', branch, baseSha], undefined, undefined, repositoryPath);
    } catch (error) {
      if (!/already exists/i.test(error instanceof Error ? error.message : String(error))) throw error;
      await this.bash.runBashWithArgs('git', ['branch', '-f', branch, baseSha], undefined, undefined, repositoryPath);
      await this.bash.runBashWithArgs('git', ['worktree', 'add', path, branch], undefined, undefined, repositoryPath);
    }
    return { path, branch };
  }

  /** Creates or reopens a Lilka-managed worktree at an explicitly owned path. */
  async createManagedWorktree(repositoryPath: string, targetPath: string, branch: string, baseSha: string): Promise<{ path: string; branch: string }> {
    await mkdir(dirname(targetPath), { recursive: true });
    const registered = await this.registeredWorktreeBranch(repositoryPath, targetPath);
    if (registered) {
      if (registered !== branch) throw new Error(`Managed worktree ${targetPath} is registered for unexpected branch ${registered}.`);
      try {
        await stat(targetPath);
        return { path: targetPath, branch };
      } catch {
        await this.bash.runBashWithArgs('git', ['worktree', 'prune'], undefined, undefined, repositoryPath);
      }
    }

    try {
      await stat(targetPath);
      throw new Error(`Managed worktree path already exists and is not registered: ${targetPath}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }

    try {
      await this.bash.runBashWithArgs('git', ['worktree', 'add', targetPath, '-b', branch, baseSha], undefined, undefined, repositoryPath);
    } catch (error) {
      if (!/already exists/i.test(error instanceof Error ? error.message : String(error))) throw error;
      const existingSha = await this.resolveCommit(repositoryPath, branch);
      if (existingSha !== baseSha) {
        throw new Error(`Managed branch ${branch} already exists at ${existingSha}, expected ${baseSha}; it was preserved for recovery.`);
      }
      await this.bash.runBashWithArgs('git', ['worktree', 'add', targetPath, branch], undefined, undefined, repositoryPath);
    }
    return { path: targetPath, branch };
  }

  /**
   * Captures safe local edits on top of baseSha without touching the user's
   * index, worktree, branch or refs. Ignored files never enter the candidate
   * list; sensitive and oversized files are deliberately left behind.
   */
  async createSafeCheckpoint(repositoryPath: string, baseSha: string): Promise<string> {
    const output = await this.bash.runBashWithArgs(
      'git',
      ['ls-files', '-z', '--modified', '--deleted', '--others', '--exclude-standard'],
      undefined,
      undefined,
      repositoryPath,
    );
    const stagedOutput = await this.bash.runBashWithArgs('git', ['diff', '--cached', '--name-only', '-z', baseSha], undefined, undefined, repositoryPath);
    const candidates = [...new Set([...output.split('\0'), ...stagedOutput.split('\0')].filter(Boolean))];
    if (candidates.length > CHECKPOINT_MAX_FILES) {
      throw new Error(`Local checkpoint has ${candidates.length} changed files; the safety limit is ${CHECKPOINT_MAX_FILES}.`);
    }

    const safe: string[] = [];
    let skippedSensitive = 0;
    let skippedOversized = 0;
    for (const path of candidates) {
      if (SENSITIVE_PATH.test(path)) {
        skippedSensitive += 1;
        continue;
      }
      try {
        const info = await stat(join(repositoryPath, path));
        if (info.isFile() && info.size > CHECKPOINT_MAX_FILE_BYTES) {
          skippedOversized += 1;
          continue;
        }
      } catch {
        // Deleted tracked files are safe to stage in the temporary index.
      }
      safe.push(path);
    }
    if (!safe.length) {
      this.logger.info(`checkpoint unchanged skippedSensitive=${skippedSensitive} skippedOversized=${skippedOversized}`);
      return baseSha;
    }

    const directory = await mkdtemp(join(tmpdir(), 'lilka-checkpoint-'));
    const indexPath = join(directory, 'index');
    try {
      await this.runGitWithIndex(repositoryPath, indexPath, ['read-tree', baseSha]);
      await this.runGitWithIndex(repositoryPath, indexPath, ['add', '-A', '--', ...safe]);
      const treeSha = (await this.runGitWithIndex(repositoryPath, indexPath, ['write-tree'])).trim();
      const checkpointSha = (
        await this.runGitWithIndex(repositoryPath, indexPath, ['commit-tree', treeSha, '-p', baseSha, '-m', 'Lilka local workspace checkpoint'])
      ).trim();
      this.logger.info(
        `checkpoint created files=${safe.length} skippedSensitive=${skippedSensitive} skippedOversized=${skippedOversized} sha="${checkpointSha}"`,
      );
      return checkpointSha;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  /** Produces a patch for tracked and untracked worktree changes via an isolated index. */
  async diffIncludingUntracked(worktreePath: string, baseSha: string): Promise<string> {
    const tracked = await this.bash.runBashWithArgs('git', ['diff', '--unified=3', baseSha], undefined, undefined, worktreePath);
    const untrackedOutput = await this.bash.runBashWithArgs('git', ['ls-files', '-z', '--others', '--exclude-standard'], undefined, undefined, worktreePath);
    const untracked = untrackedOutput.split('\0').filter(Boolean);
    if (untracked.length > CHECKPOINT_MAX_FILES) {
      throw new Error(`Workspace diff has ${untracked.length} untracked files; the safety limit is ${CHECKPOINT_MAX_FILES}.`);
    }
    const patches = [tracked];
    for (const path of untracked) patches.push(await this.diffUntrackedFile(worktreePath, path));
    return patches.filter(Boolean).join('\n');
  }

  private async diffUntrackedFile(worktreePath: string, path: string): Promise<string> {
    const result = await ExecHelper.execFile('git', ['diff', '--no-index', '--unified=3', '--', '/dev/null', path], {
      cwd: worktreePath,
      timeout: BASH_DEFAULT_TIMEOUT,
      env: process.env,
    });
    // git diff deliberately returns 1 when it found a difference.
    if (result.exitCode !== 0 && result.exitCode !== 1) {
      throw new Error(result.stderr || result.stdout || `Git exited with code ${result.exitCode}`);
    }
    return result.stdout;
  }

  private async runGitWithIndex(repositoryPath: string, indexPath: string, args: string[]): Promise<string> {
    const gitDir = (await this.bash.runBashWithArgs('git', ['rev-parse', '--path-format=absolute', '--git-dir'], undefined, undefined, repositoryPath)).trim();
    const env: NodeJS.ProcessEnv = { ...process.env };
    const overrides: Array<[string, string]> = [
      ['GIT_DIR', gitDir],
      ['GIT_WORK_TREE', repositoryPath],
      ['GIT_INDEX_FILE', indexPath],
      ['GIT_AUTHOR_NAME', process.env.GIT_AUTHOR_NAME || 'Lilka'],
      ['GIT_AUTHOR_EMAIL', process.env.GIT_AUTHOR_EMAIL || 'lilka@localhost'],
      ['GIT_COMMITTER_NAME', process.env.GIT_COMMITTER_NAME || 'Lilka'],
      ['GIT_COMMITTER_EMAIL', process.env.GIT_COMMITTER_EMAIL || 'lilka@localhost'],
    ];
    for (const [key, value] of overrides) env[key] = value;
    const result = await ExecHelper.execFile('git', args, {
      cwd: repositoryPath,
      timeout: BASH_DEFAULT_TIMEOUT,
      env,
    });
    if (result.exitCode !== 0) throw new Error(result.stderr || result.stdout || `Git exited with code ${result.exitCode}`);
    return result.stdout;
  }

  private async registeredWorktreeBranch(repositoryPath: string, targetPath: string): Promise<string | null> {
    const output = await this.bash.runBashWithArgs('git', ['worktree', 'list', '--porcelain'], undefined, undefined, repositoryPath);
    let currentPath: string | null = null;
    for (const line of output.split('\n')) {
      if (line.startsWith('worktree ')) currentPath = line.slice('worktree '.length);
      else if (currentPath === targetPath && line.startsWith('branch refs/heads/')) return line.slice('branch refs/heads/'.length);
      else if (currentPath === targetPath && line === 'detached') throw new Error(`Conversation worktree ${targetPath} is unexpectedly detached.`);
    }
    return null;
  }

  async isRegisteredWorktree(repositoryPath: string, targetPath: string, expectedBranch: string): Promise<boolean> {
    try {
      await stat(targetPath);
    } catch {
      return false;
    }
    return (await this.registeredWorktreeBranch(repositoryPath, targetPath)) === expectedBranch;
  }

  async registeredWorktreeBranchForPath(repositoryPath: string, targetPath: string): Promise<string | null> {
    return this.registeredWorktreeBranch(repositoryPath, targetPath);
  }

  async isRegisteredWorktreePath(repositoryPath: string, targetPath: string): Promise<boolean> {
    const output = await this.bash.runBashWithArgs('git', ['worktree', 'list', '--porcelain'], undefined, undefined, repositoryPath);
    return output.split('\n').some((line) => line === `worktree ${targetPath}`);
  }

  async canonicalRepositoryPath(repositoryPath: string): Promise<string> {
    this.logger.debug(`input=repositoryPath="${repositoryPath}"`);
    const commonDir = (
      await this.bash.runBashWithArgs('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], undefined, undefined, repositoryPath)
    ).trim();
    const canonicalCommonDir = await realpath(commonDir);
    const result = basename(canonicalCommonDir) === '.git' ? dirname(canonicalCommonDir) : canonicalCommonDir;
    this.logger.debug(`completed repositoryPath="${result}"`);
    return result;
  }

  async gitCommonDir(repositoryPath: string): Promise<string> {
    const commonDir = (
      await this.bash.runBashWithArgs('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], undefined, undefined, repositoryPath)
    ).trim();
    return realpath(commonDir);
  }

  async rebaseWorkspaceOnto(worktreePath: string, rootSha: string): Promise<string> {
    if (await this.hasUncommittedChanges(worktreePath)) throw new Error(`Workspace "${worktreePath}" must be committed before synchronization.`);
    await this.bash.runBashWithArgs('git', ['rebase', rootSha], undefined, undefined, worktreePath);
    return this.resolveCommit(worktreePath);
  }

  async abortWorkspaceRebase(worktreePath: string): Promise<void> {
    try {
      await this.bash.runBashWithArgs('git', ['rebase', '--abort'], undefined, undefined, worktreePath);
    } catch {
      // Rebase may have failed before creating state; preserving the original error is more useful.
    }
  }

  async prepareWorkspaceRegeneration(worktreePath: string, rootHeadSha: string): Promise<void> {
    await this.bash.runBashWithArgs('git', ['rebase', '--abort'], undefined, undefined, worktreePath).catch(() => undefined);
    await this.bash.runBashWithArgs('git', ['reset', '--hard', rootHeadSha], undefined, undefined, worktreePath);
    await this.bash.runBashWithArgs('git', ['clean', '-fd'], undefined, undefined, worktreePath);
  }

  async inspectRemoteBranch(
    repositoryPath: string,
    branch: string,
  ): Promise<{
    upstream: string | null;
    ahead: number;
    behind: number;
    headSha: string;
  }> {
    await this.bash.runBashWithArgs('git', ['fetch', '--prune', 'origin'], undefined, undefined, repositoryPath);
    const headSha = await this.resolveCommit(repositoryPath, branch);
    let upstream: string | null = null;
    try {
      upstream =
        (
          await this.bash.runBashWithArgs(
            'git',
            ['rev-parse', '--abbrev-ref', '--symbolic-full-name', `${branch}@{upstream}`],
            undefined,
            undefined,
            repositoryPath,
          )
        ).trim() || null;
    } catch {
      // A new local branch legitimately has no upstream yet.
    }
    if (!upstream) return { upstream: null, ahead: 0, behind: 0, headSha };
    const counts = await this.bash.runBashWithArgs(
      'git',
      ['rev-list', '--left-right', '--count', `${upstream}...${branch}`],
      undefined,
      undefined,
      repositoryPath,
    );
    const [behindRaw, aheadRaw] = counts.trim().split(/\s+/);
    return { upstream, behind: Number(behindRaw) || 0, ahead: Number(aheadRaw) || 0, headSha };
  }

  async pushBranch(repositoryPath: string, branch: string, hasUpstream = false): Promise<void> {
    const args = ['push'];
    if (!hasUpstream) args.push('--set-upstream', 'origin', branch);
    else args.push('origin', branch);
    await this.bash.runBashWithArgs('git', args, undefined, undefined, repositoryPath);
  }

  async createTechnicalPromotionWorktree(repositoryPath: string, promotionId: string, baseSha: string): Promise<string> {
    const targetPath = join(this.promotionsRoot, promotionId);
    await mkdir(dirname(targetPath), { recursive: true });
    try {
      await stat(targetPath);
      if (await this.isRegisteredWorktreePath(repositoryPath, targetPath)) return targetPath;
      throw new Error(`Technical promotion path already exists but is not a registered worktree: ${targetPath}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await this.bash.runBashWithArgs('git', ['worktree', 'add', '--detach', targetPath, baseSha], undefined, undefined, repositoryPath);
    return targetPath;
  }

  async resetTechnicalPromotionWorktree(worktreePath: string, baseSha: string): Promise<void> {
    try {
      await this.bash.runBashWithArgs('git', ['merge', '--abort'], undefined, undefined, worktreePath);
    } catch {
      // There may be no merge in progress after a crash or a clean retry.
    }
    await this.bash.runBashWithArgs('git', ['reset', '--hard', baseSha], undefined, undefined, worktreePath);
    await this.bash.runBashWithArgs('git', ['clean', '-fd'], undefined, undefined, worktreePath);
  }

  async mergeRootInTechnicalWorktree(worktreePath: string, promotedHeadSha: string): Promise<{ conflicted: boolean; files: string[] }> {
    try {
      await this.bash.runBashWithArgs('git', ['merge', '--no-ff', '--no-commit', promotedHeadSha], undefined, undefined, worktreePath);
      return { conflicted: false, files: [] };
    } catch (error) {
      const output = await this.bash.runBashWithArgs('git', ['diff', '--name-only', '--diff-filter=U'], undefined, undefined, worktreePath);
      const files = output
        .split('\n')
        .map((file) => file.trim())
        .filter(Boolean);
      if (!files.length) throw error;
      return { conflicted: true, files };
    }
  }

  async commitTechnicalPromotion(worktreePath: string, sourceBranch: string, promotedBranch: string): Promise<string> {
    const conflicts = await this.bash.runBashWithArgs('git', ['diff', '--name-only', '--diff-filter=U'], undefined, undefined, worktreePath);
    if (conflicts.trim()) throw new Error(`Promotion still has unresolved files: ${conflicts.trim().split('\n').join(', ')}`);
    await this.bash.runBashWithArgs('git', ['add', '-A'], undefined, undefined, worktreePath);
    await this.bash.runBashWithArgs(
      'git',
      ['-c', 'user.name=Lilka', '-c', 'user.email=workspace@lilka.local', 'commit', '--no-edit', '-m', `Merge ${promotedBranch} into ${sourceBranch}`],
      undefined,
      undefined,
      worktreePath,
    );
    return this.resolveCommit(worktreePath);
  }

  async resolveTechnicalPromotion(worktreePath: string, strategy: 'prefer_integrated' | 'prefer_current'): Promise<void> {
    const side = strategy === 'prefer_integrated' ? '--ours' : '--theirs';
    const files = (await this.bash.runBashWithArgs('git', ['diff', '--name-only', '--diff-filter=U'], undefined, undefined, worktreePath))
      .split('\n')
      .map((file) => file.trim())
      .filter(Boolean);
    if (!files.length) return;
    await this.bash.runBashWithArgs('git', ['checkout', side, '--', ...files], undefined, undefined, worktreePath);
    await this.bash.runBashWithArgs('git', ['add', '--', ...files], undefined, undefined, worktreePath);
  }

  async updateRootRefAtomically(repositoryPath: string, branch: string, expectedSha: string, resultSha: string, rootWorktreePath: string): Promise<void> {
    try {
      await this.bash.runBashWithArgs('git', ['update-ref', `refs/heads/${branch}`, resultSha, expectedSha], undefined, undefined, repositoryPath);
    } catch {
      throw new WorkspaceGitConcurrentRefUpdateError(branch);
    }
    if ((await this.currentBranch(rootWorktreePath)) !== branch) return;
    try {
      await this.bash.runBashWithArgs('git', ['read-tree', '-u', '-m', expectedSha, resultSha], undefined, undefined, rootWorktreePath);
    } catch (error) {
      try {
        await this.bash.runBashWithArgs('git', ['update-ref', `refs/heads/${branch}`, expectedSha, resultSha], undefined, undefined, repositoryPath);
      } catch (rollbackError) {
        throw new Error(`Root ref advanced but checkout synchronization and rollback failed: ${String(rollbackError)}`);
      }
      throw error;
    }
  }

  async removeTechnicalPromotionWorktree(repositoryPath: string, worktreePath: string, force = false): Promise<boolean> {
    try {
      await stat(worktreePath);
    } catch {
      await this.bash.runBashWithArgs('git', ['worktree', 'prune'], undefined, undefined, repositoryPath);
      return true;
    }
    await this.bash.runBashWithArgs('git', ['worktree', 'remove', ...(force ? ['--force'] : []), worktreePath], undefined, undefined, repositoryPath);
    return true;
  }

  async changedFiles(worktreePath: string, baseSha: string, headSha: string): Promise<string[]> {
    this.logger.debug(`input=${JSON.stringify({ worktreePath, baseSha, headSha })}`);
    const output = await this.bash.runBashWithArgs('git', ['diff', '--name-only', baseSha, headSha], undefined, undefined, worktreePath);
    const result = output
      .split('\n')
      .map((file) => file.trim())
      .filter(Boolean);
    this.logger.debug(`completed count=${result.length}`);
    return result;
  }

  async diffBetween(repositoryPath: string, baseSha: string, headSha: string): Promise<string> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, baseSha, headSha })}`);
    const result = await this.bash.runBashWithArgs(
      'git',
      ['diff', '--no-ext-diff', '--find-renames', '--binary', baseSha, headSha, '--'],
      undefined,
      undefined,
      repositoryPath,
    );
    this.logger.debug(`completed bytes=${result.length}`);
    return result;
  }

  async hasUncommittedChanges(repositoryPath: string): Promise<boolean> {
    this.logger.debug(`input=repositoryPath="${repositoryPath}"`);
    const output = await this.bash.runBashWithArgs('git', ['status', '--porcelain'], undefined, undefined, repositoryPath);
    const result = output
      .split('\n')
      .filter(Boolean)
      .some((line) => !line.endsWith(' .lilka-worktrees/') && !line.endsWith(' .lilka-worktrees'));
    this.logger.debug(`completed dirty=${result}`);
    return result;
  }

  async persistBranchChanges(worktreePath: string, message: string): Promise<{ committed: boolean; previousHeadSha: string; headSha: string }> {
    this.logger.debug(`input=${JSON.stringify({ worktreePath, message })}`);
    const previousHeadSha = await this.resolveCommit(worktreePath, 'HEAD');
    const hasChanges = await this.hasUncommittedChanges(worktreePath);
    if (!hasChanges) {
      this.logger.debug(`completed committed=false headSha=${previousHeadSha}`);
      return { committed: false, previousHeadSha, headSha: previousHeadSha };
    }
    await this.bash.runBashWithArgs('git', ['add', '-A'], undefined, undefined, worktreePath);
    await this.bash.runBashWithArgs('git', ['commit', '-m', message], undefined, undefined, worktreePath);
    const headSha = await this.resolveCommit(worktreePath, 'HEAD');
    this.logger.debug(`completed committed=true headSha=${headSha}`);
    return { committed: true, previousHeadSha, headSha };
  }

  async isAncestor(repositoryPath: string, ancestorSha: string, descendantSha: string): Promise<boolean> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, ancestorSha, descendantSha })}`);
    try {
      await this.bash.runBashWithArgs('git', ['merge-base', '--is-ancestor', ancestorSha, descendantSha], undefined, undefined, repositoryPath);
      this.logger.info('completed ancestor=true');
      return true;
    } catch {
      this.logger.info('completed ancestor=false');
      return false;
    }
  }

  async assertMergeable(repositoryPath: string, destinationSha: string, revisionSha: string): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, destinationSha, revisionSha })}`);
    await this.bash.runBashWithArgs('git', ['merge-tree', '--write-tree', destinationSha, revisionSha], undefined, undefined, repositoryPath);
    this.logger.debug('completed');
  }

  async promoteRevisionAtomically(
    repositoryPath: string,
    destinationBranch: string,
    expectedDestinationSha: string,
    revisionBaseSha: string,
    revisionSha: string,
    synchronizeCheckout = true,
    preferRevision = false,
  ): Promise<string> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, destinationBranch, expectedDestinationSha, revisionBaseSha, revisionSha })}`);
    if (await this.isAncestor(repositoryPath, revisionSha, expectedDestinationSha)) {
      this.logger.debug(`completed headSha="${expectedDestinationSha}" alreadyContained=true`);
      return expectedDestinationSha;
    }

    const directory = await mkdtemp(join(tmpdir(), 'lilka-promotion-'));
    const indexPath = join(directory, 'index');
    const patchPath = join(directory, 'agent.patch');
    let treeSha = '';
    try {
      await this.runGitWithIndex(repositoryPath, indexPath, ['read-tree', expectedDestinationSha]);
      await this.bash.runBashWithArgs(
        'git',
        ['diff', '--binary', '--full-index', `--output=${patchPath}`, revisionBaseSha, revisionSha],
        undefined,
        undefined,
        repositoryPath,
      );
      try {
        await this.runGitWithIndex(repositoryPath, indexPath, ['apply', '--cached', '--3way', patchPath]);
        treeSha = (await this.runGitWithIndex(repositoryPath, indexPath, ['write-tree'])).trim();
      } catch (patchError) {
        if (preferRevision) {
          treeSha = await this.mergeTreePreferringRevision(repositoryPath, indexPath, expectedDestinationSha, revisionBaseSha, revisionSha);
        } else if (expectedDestinationSha === revisionBaseSha) {
          throw patchError;
        } else {
          await this.assertMergeable(repositoryPath, expectedDestinationSha, revisionSha);
          treeSha = (
            await this.bash.runBashWithArgs('git', ['merge-tree', '--write-tree', expectedDestinationSha, revisionSha], undefined, undefined, repositoryPath)
          ).trim();
        }
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
    if (!treeSha) throw new Error(`Git did not produce an integration tree for revision ${revisionSha}.`);
    const commitMessage = `Promote Lilka revision ${revisionSha.slice(0, 12)}`;
    const mergeCommitSha = (
      await this.bash.runBashWithArgs(
        'git',
        ['commit-tree', treeSha, '-p', expectedDestinationSha, '-p', revisionSha, '-m', commitMessage],
        undefined,
        undefined,
        repositoryPath,
      )
    ).trim();

    try {
      await this.bash.runBashWithArgs(
        'git',
        ['update-ref', `refs/heads/${destinationBranch}`, mergeCommitSha, expectedDestinationSha],
        undefined,
        undefined,
        repositoryPath,
      );
    } catch {
      throw new WorkspaceGitConcurrentRefUpdateError(destinationBranch);
    }
    if ((await this.currentBranch(repositoryPath)) === destinationBranch) {
      if (synchronizeCheckout) {
        try {
          // update-ref gives us an atomic compare-and-swap. A two-tree read-tree
          // then updates the checked-out index/worktree only where it still
          // matches the expected old commit; concurrent local edits make it fail
          // instead of being overwritten. There is never a MERGE_HEAD.
          await this.bash.runBashWithArgs('git', ['read-tree', '-u', '-m', expectedDestinationSha, mergeCommitSha], undefined, undefined, repositoryPath);
        } catch (error) {
          try {
            await this.bash.runBashWithArgs(
              'git',
              ['update-ref', `refs/heads/${destinationBranch}`, expectedDestinationSha, mergeCommitSha],
              undefined,
              undefined,
              repositoryPath,
            );
          } catch (rollbackError) {
            throw new Error(
              `Promotion worktree update failed and ref rollback also failed. Git/DB reconciliation is required: ${
                rollbackError instanceof Error ? rollbackError.message : String(rollbackError)
              }`,
            );
          }
          throw error;
        }
      } else {
        // HEAD advanced but the worktree stays dirty. Merge the new commit into
        // the index only so git status does not show phantom deletions for paths
        // present in HEAD while local edits remain untouched on disk.
        await this.bash.runBashWithArgs('git', ['read-tree', '-m', '-i', expectedDestinationSha, mergeCommitSha], undefined, undefined, repositoryPath);
      }
    }
    this.logger.debug(`completed headSha="${mergeCommitSha}" alreadyContained=false`);
    return mergeCommitSha;
  }

  /** Overlays revision deltas onto destination, taking the revision side on overlapping paths. */
  private async mergeTreePreferringRevision(
    repositoryPath: string,
    indexPath: string,
    destinationSha: string,
    revisionBaseSha: string,
    revisionSha: string,
  ): Promise<string> {
    await this.runGitWithIndex(repositoryPath, indexPath, ['read-tree', destinationSha]);
    const changes = await this.revisionPathChanges(repositoryPath, revisionBaseSha, revisionSha);
    for (const change of changes) {
      if (change.status === 'D' || change.status === 'R') {
        if (change.fromPath) {
          try {
            await this.runGitWithIndex(repositoryPath, indexPath, ['update-index', '--force-remove', change.fromPath]);
          } catch {
            // Path may already be absent from the destination tree.
          }
        }
        if (change.status === 'D') continue;
      }
      const entry = await this.treeEntry(repositoryPath, revisionSha, change.path);
      if (!entry) {
        try {
          await this.runGitWithIndex(repositoryPath, indexPath, ['update-index', '--force-remove', change.path]);
        } catch {
          // Path may already be absent from the destination tree.
        }
        continue;
      }
      await this.runGitWithIndex(repositoryPath, indexPath, ['update-index', '--add', '--cacheinfo', entry.mode, entry.sha, change.path]);
    }
    return (await this.runGitWithIndex(repositoryPath, indexPath, ['write-tree'])).trim();
  }

  private async revisionPathChanges(
    repositoryPath: string,
    revisionBaseSha: string,
    revisionSha: string,
  ): Promise<Array<{ status: 'A' | 'M' | 'D' | 'R'; path: string; fromPath?: string }>> {
    const output = await this.bash.runBashWithArgs('git', ['diff', '--name-status', '-M', revisionBaseSha, revisionSha], undefined, undefined, repositoryPath);
    const changes: Array<{ status: 'A' | 'M' | 'D' | 'R'; path: string; fromPath?: string }> = [];
    for (const line of output.split('\n').filter(Boolean)) {
      const parts = line.split('\t');
      const statusToken = parts[0] ?? '';
      if (statusToken.startsWith('R')) {
        changes.push({ status: 'R', fromPath: parts[1], path: parts[2] ?? parts[1] ?? '' });
      } else if (statusToken.startsWith('C')) {
        changes.push({ status: 'A', path: parts[2] ?? parts[1] ?? '' });
      } else if (statusToken === 'A' || statusToken === 'M' || statusToken === 'D') {
        changes.push({ status: statusToken, path: parts[1] ?? '' });
      }
    }
    return changes.filter((change) => change.path);
  }

  private async treeEntry(repositoryPath: string, commitSha: string, path: string): Promise<{ mode: string; sha: string } | null> {
    let output = '';
    try {
      output = await this.bash.runBashWithArgs('git', ['ls-tree', commitSha, '--', path], undefined, undefined, repositoryPath);
    } catch {
      return null;
    }
    const match = output.trim().match(/^(\d+) \S+ ([0-9a-f]{40})\t/);
    if (!match) return null;
    return { mode: match[1], sha: match[2] };
  }

  async removeCleanWorktree(repositoryPath: string, worktreePath: string): Promise<boolean> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, worktreePath })}`);
    try {
      await stat(worktreePath);
    } catch {
      await this.bash.runBashWithArgs('git', ['worktree', 'prune'], undefined, undefined, repositoryPath);
      return true;
    }
    if (await this.hasUncommittedChanges(worktreePath)) {
      this.logger.warn(`worktreePath="${worktreePath}" cleanup skipped because it is dirty`);
      return false;
    }
    await this.bash.runBashWithArgs('git', ['worktree', 'remove', worktreePath], undefined, undefined, repositoryPath);
    this.logger.info('completed removed=true');
    return true;
  }

  /** Deletes only Lilka-owned branches that are already reachable from destination. */
  async removeMergedTechnicalBranch(repositoryPath: string, branch: string, destinationBranch: string): Promise<boolean> {
    this.logger.debug(`input=${JSON.stringify({ repositoryPath, branch, destinationBranch })}`);
    if (!branch.startsWith('lilka/')) return false;
    let branchSha: string;
    let destinationSha: string;
    try {
      [branchSha, destinationSha] = await Promise.all([this.resolveCommit(repositoryPath, branch), this.resolveCommit(repositoryPath, destinationBranch)]);
    } catch {
      return false;
    }
    if (!(await this.isAncestor(repositoryPath, branchSha, destinationSha))) return false;
    await this.bash.runBashWithArgs('git', ['branch', '-d', branch], undefined, undefined, repositoryPath);
    this.logger.info('completed removed=true');
    return true;
  }
}
