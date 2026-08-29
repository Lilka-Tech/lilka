import { execFile } from 'node:child_process';
import { constants, cp, lstat, mkdir, readdir, readFile, readlink, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { SKIP_DIR_NAMES } from '@/server/shared/helpers/git-workspace.helper';

const execFileAsync = promisify(execFile);

export const COMPOSITE_WORKSPACE_FILES_REPOSITORY_ID = '__workspace_files__';
export const COMPOSITE_WORKSPACE_FILES_BRANCH = 'lilka/workspace-files';
const WORKSPACE_FILES_METADATA = '.lilka-workspace-files.json';
const RESERVED_NAMES = new Set(['.git', '.lilka', '.lilka-workspace.json', WORKSPACE_FILES_METADATA]);

export type CompositeWorkspaceFilesState = {
  repositoryId: typeof COMPOSITE_WORKSPACE_FILES_REPOSITORY_ID;
  repositoryRelativePath: '.';
  repositoryPath: string;
  workspacePath: string;
  destinationBranch: typeof COMPOSITE_WORKSPACE_FILES_BRANCH;
  baseSha: string;
};

/**
 * Gives non-repository project files the same immutable-diff semantics as Git
 * members. The composite root is a small synthetic Git repository whose child
 * worktrees are ignored; only ordinary files owned by the selected project
 * folder are mirrored and tracked.
 */
@Injectable()
export class CompositeWorkspaceFilesService {
  async prepareRepositoryTransition(input: { workspaceRoot: string; repositoryRelativePath: string }): Promise<void> {
    const workspaceRoot = await realpath(input.workspaceRoot);
    const repositoryRelativePath = this.normalizeRelative(input.repositoryRelativePath);
    const workspacePath = this.safeJoin(workspaceRoot, repositoryRelativePath);
    if (!(await this.exists(workspacePath))) return;
    if (!(await this.exists(join(workspaceRoot, '.git')))) {
      throw new Error(`Cannot add repository ${repositoryRelativePath}: its composite workspace path already exists.`);
    }
    const dirty = (await this.git(workspaceRoot, ['status', '--porcelain', '--untracked-files=all', '--', repositoryRelativePath])).trim();
    if (dirty) {
      throw new Error(`Cannot add repository ${repositoryRelativePath}: loose workspace files under that path contain unpromoted changes.`);
    }
    await this.git(workspaceRoot, ['rm', '-r', '--cached', '--ignore-unmatch', '--', repositoryRelativePath]);
    const staged = await this.git(workspaceRoot, ['diff', '--cached', '--quiet'], true);
    if (!staged) await this.git(workspaceRoot, ['commit', '--no-gpg-sign', '-m', `Convert ${repositoryRelativePath} to Git repository member`]);
    const headSha = (await this.git(workspaceRoot, ['rev-parse', 'HEAD'])).trim();
    await this.writeMetadata(join(workspaceRoot, WORKSPACE_FILES_METADATA), { version: 1, baseSha: headSha });
    await rm(workspacePath, { recursive: true, force: false });
  }

  async prepare(input: { projectRoot: string; workspaceRoot: string; repositoryRelativePaths: string[] }): Promise<CompositeWorkspaceFilesState> {
    const projectRoot = await realpath(input.projectRoot);
    const workspaceRoot = await realpath(input.workspaceRoot);
    const repositories = input.repositoryRelativePaths.map((value) => this.normalizeRelative(value));
    const prunedPaths = await this.pruneFilesDeletedUpstream(projectRoot, workspaceRoot, repositories);
    const copiedPaths = await this.mirrorLooseFiles(projectRoot, workspaceRoot, repositories);
    const repository = await this.ensureRepository(workspaceRoot, repositories, [...prunedPaths, ...copiedPaths]);
    const metadataPath = join(workspaceRoot, WORKSPACE_FILES_METADATA);
    const stored = await this.readMetadata(metadataPath);
    const baseSha = repository.baselineAdvanced || !stored ? repository.headSha : stored.baseSha;
    await this.writeMetadata(metadataPath, { version: 1, baseSha });
    return {
      repositoryId: COMPOSITE_WORKSPACE_FILES_REPOSITORY_ID,
      repositoryRelativePath: '.',
      repositoryPath: workspaceRoot,
      workspacePath: workspaceRoot,
      destinationBranch: COMPOSITE_WORKSPACE_FILES_BRANCH,
      baseSha,
    };
  }

  /** Copies a completed synthetic revision back only when source files still match its immutable baseline. */
  async promote(input: { projectRoot: string; workspaceRoot: string }): Promise<{ changedFiles: string[]; headSha: string }> {
    const projectRoot = await realpath(input.projectRoot);
    const workspaceRoot = await realpath(input.workspaceRoot);
    const metadata = await this.readMetadata(join(workspaceRoot, WORKSPACE_FILES_METADATA));
    if (!metadata) throw new Error('Workspace files baseline metadata is unavailable.');
    const headSha = (await this.git(workspaceRoot, ['rev-parse', 'HEAD'])).trim();
    const changes = await this.changedPaths(workspaceRoot, metadata.baseSha, headSha);
    const conflicts: string[] = [];
    for (const change of changes) {
      const sourcePath = this.safeJoin(projectRoot, change.path);
      const workspacePath = this.safeJoin(workspaceRoot, change.path);
      const [baseline, source, desired] = await Promise.all([
        this.gitBlob(workspaceRoot, metadata.baseSha, change.path),
        this.readEntryContent(sourcePath),
        change.deleted ? Promise.resolve(null) : this.readEntryContent(workspacePath),
      ]);
      if (!change.deleted && desired === null) throw new Error(`Workspace file disappeared during promotion: ${change.path}`);
      if (!this.equalBytes(source, baseline) && !this.equalBytes(source, desired)) conflicts.push(change.path);
    }
    if (conflicts.length) throw new Error(`Workspace files conflict: source changed since baseline (${conflicts.join(', ')}).`);
    for (const change of changes) {
      const sourcePath = this.safeJoin(projectRoot, change.path);
      const workspacePath = this.safeJoin(workspaceRoot, change.path);
      if (change.deleted) {
        await rm(sourcePath, { force: true });
        continue;
      }
      const desired = await this.readEntryContent(workspacePath);
      const current = await this.readEntryContent(sourcePath);
      if (this.equalBytes(current, desired)) continue;
      await mkdir(dirname(sourcePath), { recursive: true });
      const temporaryPath = `${sourcePath}.lilka-${process.pid}-${Date.now()}`;
      if ((await lstat(workspacePath)).isSymbolicLink()) {
        await symlink(await readlink(workspacePath), temporaryPath);
      } else {
        await cp(workspacePath, temporaryPath, { recursive: false, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE });
      }
      await rename(temporaryPath, sourcePath);
    }
    return { changedFiles: changes.map((change) => change.path), headSha };
  }

  private async mirrorLooseFiles(projectRoot: string, workspaceRoot: string, repositories: string[]): Promise<string[]> {
    const copiedPaths: string[] = [];
    const visit = async (sourceDirectory: string): Promise<void> => {
      const entries = await readdir(sourceDirectory, { withFileTypes: true });
      for (const entry of entries) {
        const sourcePath = join(sourceDirectory, entry.name);
        const relativePath = this.normalizeRelative(relative(projectRoot, sourcePath));
        if (RESERVED_NAMES.has(entry.name) || SKIP_DIR_NAMES.has(entry.name) || this.isRepositoryPath(relativePath, repositories)) continue;
        const destinationPath = join(workspaceRoot, relativePath);
        // Mirror symlinks as symlinks, the same way Git stores them (a 120000 blob
        // holding the target path) — dereferencing would silently drop directory
        // symlinks and symlinks pointing outside the project entirely.
        if (entry.isSymbolicLink()) {
          if (!(await this.exists(destinationPath))) {
            await mkdir(dirname(destinationPath), { recursive: true });
            await symlink(await readlink(sourcePath), destinationPath);
            copiedPaths.push(relativePath);
          }
          continue;
        }
        if (entry.isDirectory()) {
          await mkdir(destinationPath, { recursive: true });
          await visit(sourcePath);
          continue;
        }
        if (!(await this.exists(destinationPath))) {
          await mkdir(dirname(destinationPath), { recursive: true });
          await cp(sourcePath, destinationPath, { recursive: false, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE });
          copiedPaths.push(relativePath);
        }
      }
    };
    await visit(projectRoot);
    return copiedPaths;
  }

  /**
   * Removes workspace mirror files whose source under `projectRoot` was deleted
   * since the last `prepare()`. Only prunes copies that still match the last
   * commit (untouched by an agent); a copy an agent has edited is left in place
   * so its work is never silently discarded, and the drift resolves itself once
   * that path is promoted or the source reappears.
   */
  private async pruneFilesDeletedUpstream(projectRoot: string, workspaceRoot: string, repositories: string[]): Promise<string[]> {
    if (!(await this.exists(join(workspaceRoot, '.git')))) return [];
    const tracked = (await this.git(workspaceRoot, ['ls-files']))
      .split('\n')
      .filter(Boolean)
      .filter((path) => !RESERVED_NAMES.has(path) && !this.isRepositoryPath(path, repositories));
    const prunedPaths: string[] = [];
    for (const relativePath of tracked) {
      const sourcePath = this.safeJoin(projectRoot, relativePath);
      const workspacePath = this.safeJoin(workspaceRoot, relativePath);
      if (await this.exists(sourcePath)) continue;
      if (!(await this.exists(workspacePath))) continue;
      const unchangedSinceBaseline = await this.git(workspaceRoot, ['diff', '--quiet', 'HEAD', '--', relativePath], true);
      if (!unchangedSinceBaseline) continue;
      await rm(workspacePath, { recursive: true, force: false });
      prunedPaths.push(relativePath);
    }
    return prunedPaths;
  }

  /**
   * Advances the immutable baseline only for pure environmental sync (loose
   * files that newly appeared in, or were removed from, the source project —
   * nothing an agent did, so there is nothing to promote back). Anything else
   * touched directly inside the workspace — an agent editing a loose file in
   * place — is captured in a second, separate commit that does NOT move the
   * baseline, so promote() (which diffs commits, not the working tree) still
   * sees it as a pending change instead of silently absorbing and dropping it.
   */
  private async ensureRepository(workspaceRoot: string, repositories: string[], syncPaths: string[]): Promise<{ headSha: string; baselineAdvanced: boolean }> {
    const gitDirectory = join(workspaceRoot, '.git');
    if (!(await this.exists(gitDirectory))) {
      await this.git(workspaceRoot, ['init', '-b', COMPOSITE_WORKSPACE_FILES_BRANCH]);
      await this.git(workspaceRoot, ['config', 'user.name', 'Lilka Workspace']);
      await this.git(workspaceRoot, ['config', 'user.email', 'workspace@lilka.local']);
    }
    const ignore = ['/.lilka-workspace.json', `/${WORKSPACE_FILES_METADATA}`, ...repositories.map((path) => `/${path}/`)].join('\n');
    const ignorePath = join(gitDirectory, 'info', 'exclude');
    await mkdir(dirname(ignorePath), { recursive: true });
    const currentIgnore = await readFile(ignorePath, 'utf8').catch(() => '');
    if (currentIgnore !== `${ignore}\n`) await writeFile(ignorePath, `${ignore}\n`, 'utf8');
    const hasHead = await this.git(workspaceRoot, ['rev-parse', '--verify', 'HEAD'], true);
    if (!hasHead) {
      await this.git(workspaceRoot, ['add', '-A']);
      await this.git(workspaceRoot, ['commit', '--allow-empty', '--no-gpg-sign', '-m', 'Lilka workspace files baseline']);
      return { headSha: (await this.git(workspaceRoot, ['rev-parse', 'HEAD'])).trim(), baselineAdvanced: true };
    }
    if (syncPaths.length) await this.git(workspaceRoot, ['add', '--', ...syncPaths]);
    const syncStagedEmpty = await this.git(workspaceRoot, ['diff', '--cached', '--quiet'], true);
    if (!syncStagedEmpty) await this.git(workspaceRoot, ['commit', '--no-gpg-sign', '-m', 'Sync project workspace files']);
    const headSha = (await this.git(workspaceRoot, ['rev-parse', 'HEAD'])).trim();

    await this.git(workspaceRoot, ['add', '-A']);
    const driftStagedEmpty = await this.git(workspaceRoot, ['diff', '--cached', '--quiet'], true);
    if (!driftStagedEmpty) await this.git(workspaceRoot, ['commit', '--no-gpg-sign', '-m', 'Capture workspace edits']);

    return { headSha, baselineAdvanced: !syncStagedEmpty };
  }

  private async changedPaths(workspaceRoot: string, baseSha: string, headSha: string): Promise<Array<{ path: string; deleted: boolean }>> {
    const output = await this.git(workspaceRoot, ['diff', '--name-status', '-z', '--find-renames', baseSha, headSha]);
    const fields = output.split('\0');
    const changes: Array<{ path: string; deleted: boolean }> = [];
    for (let index = 0; index < fields.length; ) {
      const status = fields[index++];
      if (!status) break;
      const firstPath = fields[index++];
      if (!firstPath) throw new Error('Malformed workspace files diff.');
      if (status.startsWith('R') || status.startsWith('C')) {
        const nextPath = fields[index++];
        if (!nextPath) throw new Error('Malformed workspace files rename diff.');
        if (status.startsWith('R')) changes.push({ path: firstPath, deleted: true });
        changes.push({ path: nextPath, deleted: false });
      } else {
        changes.push({ path: firstPath, deleted: status === 'D' });
      }
    }
    return changes.filter((change) => !RESERVED_NAMES.has(change.path));
  }

  private async gitBlob(workspaceRoot: string, sha: string, path: string): Promise<Buffer | null> {
    try {
      const result = await execFileAsync('git', ['-C', workspaceRoot, 'show', `${sha}:${path}`], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
      return result.stdout;
    } catch {
      return null;
    }
  }

  private safeJoin(root: string, path: string): string {
    const normalized = path.replaceAll('\\', '/');
    if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) throw new Error(`Unsafe workspace file path: ${path}`);
    const target = resolve(root, normalized);
    if (!target.startsWith(`${root}${sep}`)) throw new Error(`Workspace file escapes its project root: ${path}`);
    return target;
  }

  /** Reads a symlink's recorded target (matching how Git diffs a 120000 blob) rather than dereferencing it like readFile would. */
  private async readEntryContent(path: string): Promise<Buffer | null> {
    try {
      const stats = await lstat(path);
      return stats.isSymbolicLink() ? Buffer.from(await readlink(path), 'utf8') : await readFile(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  private equalBytes(left: Buffer | null, right: Buffer | null): boolean {
    return left === null || right === null ? left === right : left.equals(right);
  }

  private async readMetadata(path: string): Promise<{ version: 1; baseSha: string } | null> {
    try {
      const value = JSON.parse(await readFile(path, 'utf8')) as { version?: unknown; baseSha?: unknown };
      if (value.version !== 1 || typeof value.baseSha !== 'string' || !value.baseSha) throw new Error('invalid metadata');
      return { version: 1, baseSha: value.baseSha };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new Error(`Composite workspace files metadata is invalid: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async writeMetadata(path: string, value: { version: 1; baseSha: string }): Promise<void> {
    const temporaryPath = `${path}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(temporaryPath, `${JSON.stringify(value)}\n`, { encoding: 'utf8', flag: 'wx' });
    await rename(temporaryPath, path);
  }

  private isRepositoryPath(path: string, repositories: string[]): boolean {
    return repositories.some((repository) => path === repository || path.startsWith(`${repository}/`));
  }

  private normalizeRelative(value: string): string {
    const normalized = value.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/\/$/u, '');
    if (!normalized || normalized === '.' || resolve('/', normalized) === '/' || normalized.split('/').includes('..')) {
      throw new Error(`Unsafe composite workspace relative path: ${value}`);
    }
    return normalized;
  }

  private async git(cwd: string, args: string[]): Promise<string>;
  private async git(cwd: string, args: string[], returnSuccess: true): Promise<boolean>;
  private async git(cwd: string, args: string[], returnSuccess = false): Promise<string | boolean> {
    try {
      const result = await execFileAsync('git', ['-C', cwd, ...args], { maxBuffer: 16 * 1024 * 1024 });
      return returnSuccess ? true : result.stdout;
    } catch (error) {
      if (returnSuccess) return false;
      const stderr = (error as { stderr?: string }).stderr?.trim();
      throw new Error(stderr || `Git ${args[0] ?? 'command'} failed for composite workspace files.`);
    }
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await lstat(path);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }
}
