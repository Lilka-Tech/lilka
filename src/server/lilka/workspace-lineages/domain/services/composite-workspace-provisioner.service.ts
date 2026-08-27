import { mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CompositeWorkspaceFilesService } from './composite-workspace-files.service';
import { WorkspaceGitService } from './workspace-git.service';
import { WorkspaceSessionGitQueueService } from './workspace-session-git-queue.service';

export const COMPOSITE_WORKSPACE_MANIFEST = '.lilka-workspace.json';
const MANIFEST_VERSION = 1 as const;

export interface CompositeWorkspaceMemberInput {
  repositoryPath: string;
  repositoryRelativePath?: string;
  baseSha?: string;
  checkpointPath?: string;
}

export interface CompositeWorkspaceMember {
  repositoryPath: string;
  repositoryRelativePath: string;
  worktreePath: string;
  branch: string;
  baseSha: string;
}

export interface CompositeWorkspaceManifest {
  version: typeof MANIFEST_VERSION;
  bundleId: string;
  projectRoot: string;
  createdAt: string;
  repositories: CompositeWorkspaceMember[];
}

export interface CompositeWorkspaceProvisionResult {
  root: string;
  manifestPath: string;
  manifest: CompositeWorkspaceManifest;
  reused: boolean;
}

@Injectable()
export class CompositeWorkspaceProvisionerService {
  private readonly workspacesRoot = join(process.env.LILKA_HOME?.trim() || join(homedir(), '.lilka'), 'workspaces');

  constructor(
    private readonly git: WorkspaceGitService,
    private readonly gitQueue: WorkspaceSessionGitQueueService,
    @InjectPinoLogger(CompositeWorkspaceProvisionerService.name) private readonly logger: PinoLogger,
    @Optional() private readonly workspaceFiles?: CompositeWorkspaceFilesService,
  ) {}

  async provision(input: { bundleId: string; projectRoot: string; repositories: CompositeWorkspaceMemberInput[] }): Promise<CompositeWorkspaceProvisionResult> {
    if (!input.bundleId.trim() || input.bundleId.includes('/') || input.bundleId.includes('\\')) throw new Error('Composite workspace bundleId is invalid.');
    if (input.repositories.length === 0) throw new Error('Composite workspace requires at least one Git repository.');

    const projectRoot = await realpath(input.projectRoot);
    const normalized = await Promise.all(
      input.repositories.map(async (member) => {
        const repositoryPath = await this.git.canonicalRepositoryPath(member.repositoryPath);
        const derivedRelativePath = relative(projectRoot, repositoryPath) || '.';
        const repositoryRelativePath = member.repositoryRelativePath ?? derivedRelativePath;
        this.assertSafeRelativePath(repositoryRelativePath);
        if (resolve(projectRoot, repositoryRelativePath) !== repositoryPath) {
          throw new Error(`Repository relative path "${repositoryRelativePath}" does not resolve to ${repositoryPath}.`);
        }
        return { repositoryPath, repositoryRelativePath, baseSha: member.baseSha, checkpointPath: member.checkpointPath };
      }),
    );
    this.assertIndependentMembers(normalized);
    normalized.sort((left, right) => left.repositoryPath.localeCompare(right.repositoryPath));

    return this.gitQueue.runExclusiveMany([`bundle:${input.bundleId}`, ...normalized.map((member) => `repository:${member.repositoryPath}`)], () =>
      this.provisionLocked(input.bundleId, projectRoot, normalized),
    );
  }

  async cleanupBundle(bundleId: string): Promise<boolean> {
    const root = join(this.workspacesRoot, bundleId);
    const manifest = await this.readManifest(join(root, COMPOSITE_WORKSPACE_MANIFEST));
    if (!manifest || manifest.bundleId !== bundleId) return false;
    for (const member of manifest.repositories) {
      if (await this.git.isRegisteredWorktree(member.repositoryPath, member.worktreePath, member.branch)) return false;
    }
    await rm(root, { recursive: true, force: true });
    return true;
  }

  /**
   * Moves one member of an existing composite conversation to another product
   * root. Other repositories keep their current worktrees and baselines.
   */
  async replaceMemberBase(input: {
    bundleId: string;
    repositoryPath: string;
    baseSha: string;
    previousDestinationBranch: string;
  }): Promise<CompositeWorkspaceMember> {
    const root = join(this.workspacesRoot, input.bundleId);
    const manifestPath = join(root, COMPOSITE_WORKSPACE_MANIFEST);
    return this.gitQueue.runExclusiveMany([`bundle:${input.bundleId}`, `repository:${input.repositoryPath}`], async () => {
      const manifest = await this.readManifest(manifestPath);
      if (!manifest || manifest.bundleId !== input.bundleId) throw new Error(`Composite workspace ${input.bundleId} is unavailable.`);
      const member = manifest.repositories.find((candidate) => candidate.repositoryPath === input.repositoryPath);
      if (!member) throw new Error(`Repository ${input.repositoryPath} is not a member of composite workspace ${input.bundleId}.`);
      if (!(await this.git.removeCleanWorktree(member.repositoryPath, member.worktreePath))) {
        throw new Error('The selected repository worktree has local changes and cannot switch roots before they are integrated.');
      }
      const removedBranch = await this.git.removeMergedTechnicalBranch(member.repositoryPath, member.branch, input.previousDestinationBranch);
      if (!removedBranch) {
        await this.git.createManagedWorktree(member.repositoryPath, member.worktreePath, member.branch, member.baseSha);
        throw new Error(`Managed branch ${member.branch} is not fully integrated and was preserved.`);
      }
      try {
        await this.git.createManagedWorktree(member.repositoryPath, member.worktreePath, member.branch, input.baseSha);
      } catch (error) {
        await this.git.createManagedWorktree(member.repositoryPath, member.worktreePath, member.branch, member.baseSha).catch(() => undefined);
        throw error;
      }
      const replacement = { ...member, baseSha: input.baseSha };
      const updated = {
        ...manifest,
        repositories: manifest.repositories.map((candidate) => (candidate.repositoryPath === member.repositoryPath ? replacement : candidate)),
      };
      await this.writeManifest(manifestPath, updated);
      return replacement;
    });
  }

  private async provisionLocked(
    bundleId: string,
    projectRoot: string,
    repositories: Array<{ repositoryPath: string; repositoryRelativePath: string; baseSha?: string; checkpointPath?: string }>,
  ): Promise<CompositeWorkspaceProvisionResult> {
    const root = join(this.workspacesRoot, bundleId);
    const manifestPath = join(root, COMPOSITE_WORKSPACE_MANIFEST);
    const existing = await this.readManifest(manifestPath);
    if (existing) return this.reuseExisting(root, manifestPath, bundleId, projectRoot, repositories, existing);

    const rootExisted = await this.pathExists(root);
    if (rootExisted) {
      const entries = await import('node:fs/promises').then(({ readdir }) => readdir(root));
      if (entries.length > 0) throw new Error(`Composite workspace root already exists without a manifest: ${root}`);
    }
    await mkdir(root, { recursive: true });

    const created: CompositeWorkspaceMember[] = [];
    try {
      for (const repository of repositories) {
        const baseSha = repository.baseSha ?? (await this.git.resolveCommit(repository.repositoryPath));
        const checkpointSha = await this.git.createSafeCheckpoint(repository.checkpointPath ?? repository.repositoryPath, baseSha);
        const worktreePath = repository.repositoryRelativePath === '.' ? root : join(root, repository.repositoryRelativePath);
        const branch = this.branchName(bundleId);
        const prepared = { ...repository, worktreePath, branch, baseSha: checkpointSha };
        try {
          await this.git.createManagedWorktree(repository.repositoryPath, worktreePath, branch, checkpointSha);
          created.push(prepared);
        } catch (error) {
          // A terminated Git process can report failure after registering its
          // worktree. Include that artifact in conservative rollback handling.
          if (await this.git.isRegisteredWorktree(repository.repositoryPath, worktreePath, branch)) created.push(prepared);
          throw error;
        }
      }
      const manifest: CompositeWorkspaceManifest = {
        version: MANIFEST_VERSION,
        bundleId,
        projectRoot,
        createdAt: new Date().toISOString(),
        repositories: created,
      };
      await this.writeManifest(manifestPath, manifest);
      this.logger.info(`composite workspace provisioned bundleId="${bundleId}" repositories=${created.length}`);
      return { root, manifestPath, manifest, reused: false };
    } catch (error) {
      const preserved: string[] = [];
      for (const member of [...created].reverse()) {
        if (!(await this.git.removeCleanWorktree(member.repositoryPath, member.worktreePath))) preserved.push(member.worktreePath);
      }
      if (!rootExisted && preserved.length === 0) await rm(root, { recursive: true, force: true });
      if (preserved.length > 0) {
        throw new Error(
          `Composite workspace preparation failed and dirty worktrees were preserved at: ${preserved.join(', ')}. Cause: ${this.errorMessage(error)}`,
        );
      }
      throw error;
    }
  }

  private async reuseExisting(
    root: string,
    manifestPath: string,
    bundleId: string,
    projectRoot: string,
    repositories: Array<{ repositoryPath: string; repositoryRelativePath: string; baseSha?: string; checkpointPath?: string }>,
    manifest: CompositeWorkspaceManifest,
  ): Promise<CompositeWorkspaceProvisionResult> {
    if (manifest.version !== MANIFEST_VERSION || manifest.bundleId !== bundleId || manifest.projectRoot !== projectRoot) {
      throw new Error(`Composite workspace manifest does not match bundle ${bundleId}.`);
    }
    for (const member of manifest.repositories) {
      const expectedWorktreePath = join(root, member.repositoryRelativePath);
      if (member.worktreePath !== expectedWorktreePath || member.branch !== this.branchName(bundleId)) {
        throw new Error(`Composite workspace member ${member.repositoryRelativePath} has unsafe managed metadata; the workspace was preserved.`);
      }
      if (!(await this.git.isRegisteredWorktree(member.repositoryPath, member.worktreePath, member.branch))) {
        throw new Error(`Composite workspace member ${member.repositoryRelativePath} is unavailable or not registered; the workspace was preserved.`);
      }
    }

    const recordedByRelativePath = new Map(manifest.repositories.map((member) => [member.repositoryRelativePath, member]));
    const recordedByRepositoryPath = new Map(manifest.repositories.map((member) => [member.repositoryPath, member]));
    for (const repository of repositories) {
      const relativeMatch = recordedByRelativePath.get(repository.repositoryRelativePath);
      const repositoryMatch = recordedByRepositoryPath.get(repository.repositoryPath);
      if (relativeMatch && relativeMatch.repositoryPath !== repository.repositoryPath) {
        throw new Error(`Composite workspace repository path changed for ${repository.repositoryRelativePath}; the workspace was preserved.`);
      }
      if (repositoryMatch && repositoryMatch.repositoryRelativePath !== repository.repositoryRelativePath) {
        throw new Error(`Composite workspace relative path changed for ${repository.repositoryPath}; the workspace was preserved.`);
      }
    }

    const additions = repositories.filter((repository) => !recordedByRepositoryPath.has(repository.repositoryPath));
    if (additions.length === 0) return { root, manifestPath, manifest, reused: true };

    const created: CompositeWorkspaceMember[] = [];
    try {
      for (const repository of additions) {
        const baseSha = repository.baseSha ?? (await this.git.resolveCommit(repository.repositoryPath));
        const checkpointSha = await this.git.createSafeCheckpoint(repository.checkpointPath ?? repository.repositoryPath, baseSha);
        const worktreePath = join(root, repository.repositoryRelativePath);
        const branch = this.branchName(bundleId);
        const prepared = { ...repository, worktreePath, branch, baseSha: checkpointSha };
        try {
          await this.workspaceFiles?.prepareRepositoryTransition({
            workspaceRoot: root,
            repositoryRelativePath: repository.repositoryRelativePath,
          });
          await this.git.createManagedWorktree(repository.repositoryPath, worktreePath, branch, checkpointSha);
          created.push(prepared);
        } catch (error) {
          if (await this.git.isRegisteredWorktree(repository.repositoryPath, worktreePath, branch)) created.push(prepared);
          throw error;
        }
      }
      const reconciled: CompositeWorkspaceManifest = {
        ...manifest,
        repositories: [...manifest.repositories, ...created].sort((left, right) => left.repositoryPath.localeCompare(right.repositoryPath)),
      };
      await this.writeManifest(manifestPath, reconciled);
      this.logger.info(`composite workspace reconciled bundleId="${bundleId}" added=${created.length} repositories=${reconciled.repositories.length}`);
      return { root, manifestPath, manifest: reconciled, reused: false };
    } catch (error) {
      const preserved: string[] = [];
      for (const member of [...created].reverse()) {
        if (!(await this.git.removeCleanWorktree(member.repositoryPath, member.worktreePath))) preserved.push(member.worktreePath);
      }
      if (preserved.length > 0) {
        throw new Error(
          `Composite workspace reconciliation failed and dirty new worktrees were preserved at: ${preserved.join(', ')}. Cause: ${this.errorMessage(error)}`,
        );
      }
      throw error;
    }
  }

  private assertSafeRelativePath(value: string): void {
    if (!value || value === '.' || isAbsolute(value) || value.split(/[\\/]+/).some((part) => part === '..')) {
      throw new Error(`Unsafe repository relative path: ${value}`);
    }
    if (value === COMPOSITE_WORKSPACE_MANIFEST || value.split(/[\\/]+/)[0] === COMPOSITE_WORKSPACE_MANIFEST) {
      throw new Error(`Repository path collides with reserved manifest: ${value}`);
    }
  }

  private assertIndependentMembers(repositories: Array<{ repositoryPath: string; repositoryRelativePath: string }>): void {
    const paths = repositories.map((member) => member.repositoryPath).sort();
    for (let index = 0; index < paths.length; index += 1) {
      const current = paths[index];
      if (current === undefined) continue;
      if (paths[index - 1] === current) throw new Error(`Duplicate Git repository: ${current}`);
      for (let otherIndex = index + 1; otherIndex < paths.length; otherIndex += 1) {
        if (paths[otherIndex]?.startsWith(`${current}${sep}`)) throw new Error(`Nested Git repositories cannot share one composite workspace: ${current}`);
      }
    }
    const relativePaths = new Set<string>();
    for (const repository of repositories) {
      if (relativePaths.has(repository.repositoryRelativePath)) throw new Error(`Duplicate repository relative path: ${repository.repositoryRelativePath}`);
      relativePaths.add(repository.repositoryRelativePath);
    }
  }

  private branchName(bundleId: string): string {
    const safe = bundleId.replace(/[^a-zA-Z0-9._-]/g, '-');
    return `lilka/workspace-${safe}`;
  }

  private async writeManifest(manifestPath: string, manifest: CompositeWorkspaceManifest): Promise<void> {
    const temporaryPath = `${manifestPath}.tmp-${process.pid}-${Date.now()}`;
    await writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    await import('node:fs/promises').then(({ rename }) => rename(temporaryPath, manifestPath));
  }

  private async readManifest(manifestPath: string): Promise<CompositeWorkspaceManifest | null> {
    try {
      return JSON.parse(await readFile(manifestPath, 'utf8')) as CompositeWorkspaceManifest;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new Error(`Composite workspace manifest is invalid: ${this.errorMessage(error)}`);
    }
  }

  private async pathExists(targetPath: string): Promise<boolean> {
    try {
      await stat(targetPath);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
