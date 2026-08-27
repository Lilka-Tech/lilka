import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { WorkspaceRootEntity } from '../entities/workspace-root.entity';
import { WorkspaceRootKind, WorkspaceRootStatus, WorkspaceSyncStatus } from '../enums/workspace-lineage.enum';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { WorkspaceRootRepository } from '../repositories/workspace-root.repository';
import { WorkspaceRootPromotionRepository } from '../repositories/workspace-root-promotion.repository';
import { WorkspaceSessionRepository } from '../repositories/workspace-session.repository';
import { WorkspaceGitService } from './workspace-git.service';

@Injectable()
export class WorkspaceRootService {
  private readonly queues = new Map<string, Promise<void>>();
  private readonly rootsPath = join(process.env.LILKA_HOME?.trim() || join(homedir(), '.lilka'), 'workspace-roots');

  constructor(
    private readonly roots: WorkspaceRootRepository,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly git: WorkspaceGitService,
    private readonly sessions: WorkspaceSessionRepository,
    private readonly rootPromotions: WorkspaceRootPromotionRepository,
  ) {}

  async ensurePhysicalRoot(input: { projectId?: string | null; repositoryId?: string; repositoryPath: string; branch?: string }): Promise<WorkspaceRootEntity> {
    const repositoryPath = await this.git.canonicalRepositoryPath(input.repositoryPath);
    const gitCommonDir = await this.git.gitCommonDir(repositoryPath);
    const branch = input.branch || (await this.git.currentBranch(repositoryPath));
    if (!branch) throw new Error(`Repository "${repositoryPath}" must have a checked-out branch.`);
    const existing = await this.roots.findByGitBranch(gitCommonDir, branch);
    if (existing) return existing;
    const checkedOutBranch = await this.git.currentBranch(repositoryPath);
    if (checkedOutBranch !== branch) {
      const id = randomUUID();
      const path = join(this.rootsPath, id);
      const headSha = await this.git.resolveCommit(repositoryPath, branch);
      await this.git.createManagedWorktree(repositoryPath, path, branch, headSha);
      return this.roots.create({
        id,
        projectId: input.projectId ?? null,
        repositoryId: input.repositoryId ?? repositoryPath,
        repositoryPath,
        gitCommonDir,
        branch,
        worktreePath: path,
        kind: WorkspaceRootKind.MANAGED_WORKTREE,
        headSha,
        status: WorkspaceRootStatus.ACTIVE,
      });
    }
    return this.roots.create({
      projectId: input.projectId ?? null,
      repositoryId: input.repositoryId ?? repositoryPath,
      repositoryPath,
      gitCommonDir,
      branch,
      worktreePath: repositoryPath,
      kind: WorkspaceRootKind.PHYSICAL_CHECKOUT,
      headSha: await this.git.resolveCommit(repositoryPath, branch),
      status: WorkspaceRootStatus.ACTIVE,
    });
  }

  async createFeatureRoot(input: { projectId: string; repositoryId?: string; sourceRootId: string; branch: string }): Promise<WorkspaceRootEntity> {
    const source = await this.require(input.sourceRootId);
    if (source.projectId !== input.projectId) throw new Error('WORKSPACE_ROOT_PROJECT_MISMATCH');
    if (input.repositoryId && input.repositoryId !== source.repositoryId) throw new Error('WORKSPACE_ROOT_REPOSITORY_MISMATCH');
    await this.git.assertProductBranchName(source.repositoryPath, input.branch);
    return this.serialize(source.id, async () => {
      const existing = await this.roots.findByGitBranch(source.gitCommonDir, input.branch);
      if (existing) return existing;
      const id = randomUUID();
      const path = join(this.rootsPath, id);
      await this.git.createManagedWorktree(source.repositoryPath, path, input.branch, source.headSha);
      return this.roots.create({
        id,
        projectId: input.projectId,
        repositoryId: input.repositoryId ?? source.repositoryId,
        repositoryPath: source.repositoryPath,
        gitCommonDir: source.gitCommonDir,
        branch: input.branch,
        worktreePath: path,
        kind: WorkspaceRootKind.MANAGED_WORKTREE,
        sourceRootId: source.id,
        sourceBaseSha: source.headSha,
        headSha: source.headSha,
        lastPromotedHeadSha: source.headSha,
        status: WorkspaceRootStatus.ACTIVE,
      });
    });
  }

  list(projectId: string, repositoryId?: string): Promise<WorkspaceRootEntity[]> {
    return this.roots.findByProject(projectId, repositoryId);
  }

  require(id: string): Promise<WorkspaceRootEntity> {
    return this.roots.findById(id).then((root) => {
      if (!root) throw new Error(`Workspace root ${id} not found.`);
      return root;
    });
  }

  async attachLineage(lineageId: string, rootId: string): Promise<void> {
    const root = await this.require(rootId);
    await this.lineages.update(lineageId, { workspaceRootId: root.id, destinationBranch: root.branch });
  }

  async publish(rootId: string): Promise<WorkspaceRootEntity> {
    const root = await this.require(rootId);
    if (root.status !== WorkspaceRootStatus.ACTIVE) throw new Error(`Workspace root ${root.id} is ${root.status} and cannot be published.`);
    const activeLineages = await this.lineages.findByRootId(root.id);
    if (activeLineages.some((lineage) => lineage.activeTaskId)) throw new Error(`Workspace root ${root.id} has active agents and cannot be published.`);
    const activeSessions = await this.sessions.findActiveByRootId(root.id);
    if (activeSessions.some((session) => session.syncStatus !== WorkspaceSyncStatus.SYNCED)) {
      throw new Error(`Workspace root ${root.id} has pending or conflicted worktrees and cannot be published.`);
    }
    const activePromotion = await this.rootPromotions.findOpenForRoot(root.id);
    if (activePromotion) throw new Error(`Workspace root ${root.id} has an active or conflicted promotion and cannot be published.`);
    try {
      const remote = await this.git.inspectRemoteBranch(root.worktreePath, root.branch);
      await this.roots.update(root.id, { upstream: remote.upstream, ahead: remote.ahead, behind: remote.behind, publishError: null });
      if (remote.behind > 0) {
        throw new Error(`Workspace root ${root.branch} is behind ${remote.upstream} by ${remote.behind} commit(s); synchronize it before publishing.`);
      }
      await this.git.pushBranch(root.worktreePath, root.branch, Boolean(remote.upstream));
      return (
        (await this.roots.update(root.id, {
          upstream: remote.upstream ?? `origin/${root.branch}`,
          ahead: 0,
          behind: 0,
          publishedSha: remote.headSha,
          publishedAt: new Date(),
          publishError: null,
        })) ?? root
      );
    } catch (error) {
      await this.roots.update(root.id, { publishError: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  async close(rootId: string): Promise<WorkspaceRootEntity> {
    const root = await this.require(rootId);
    const lineages = await this.lineages.findByRootId(root.id);
    if (lineages.some((lineage) => lineage.activeTaskId || lineage.activeWorktreePath)) {
      throw new Error(`Workspace root ${root.branch} still has active worktrees.`);
    }
    const sessions = await this.sessions.findActiveByRootId(root.id);
    if (sessions.some((session) => session.syncStatus !== WorkspaceSyncStatus.SYNCED)) {
      throw new Error(`Workspace root ${root.branch} has pending or conflicted sessions.`);
    }
    if (await this.rootPromotions.findOpenForRoot(root.id)) throw new Error(`Workspace root ${root.branch} has an open promotion.`);
    if (root.kind === WorkspaceRootKind.MANAGED_WORKTREE) {
      const removed = await this.git.removeCleanWorktree(root.repositoryPath, root.worktreePath);
      if (!removed) throw new Error(`Workspace root ${root.branch} is dirty and was preserved.`);
    }
    return (await this.roots.update(root.id, { status: WorkspaceRootStatus.CLOSED })) ?? root;
  }

  serialize<T>(rootId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(rootId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => (release = resolve));
    const tail = previous.catch(() => undefined).then(() => current);
    this.queues.set(rootId, tail);
    return previous
      .catch(() => undefined)
      .then(operation)
      .finally(() => {
        release();
        if (this.queues.get(rootId) === tail) this.queues.delete(rootId);
      });
  }

  serializeMany<T>(rootIds: string[], operation: () => Promise<T>): Promise<T> {
    const ordered = [...new Set(rootIds)].sort();
    const acquire = (index: number): Promise<T> => {
      const rootId = ordered[index];
      if (!rootId) return operation();
      return this.serialize(rootId, () => acquire(index + 1));
    };
    return acquire(0);
  }
}
