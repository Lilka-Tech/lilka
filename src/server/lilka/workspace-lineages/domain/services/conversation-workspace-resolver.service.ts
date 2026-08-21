import * as os from 'node:os';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { GitWorkspaceKind, inspectGitWorkspace } from '@/server/shared/helpers/git-workspace.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { WorkspaceBundleEntity } from '../entities/workspace-bundle.entity';
import { WorkspaceLineageEntity } from '../entities/workspace-lineage.entity';
import { WorkspaceBundleStatus, WorkspaceLineageStatus } from '../enums/workspace-lineage.enum';
import { WorkspaceBundleRepository } from '../repositories/workspace-bundle.repository';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { CompositeWorkspaceFilesService, type CompositeWorkspaceFilesState } from './composite-workspace-files.service';
import { CompositeWorkspaceProvisionerService } from './composite-workspace-provisioner.service';
import { WorkspaceGitService } from './workspace-git.service';
import { WorkspaceLineageService } from './workspace-lineage.service';

export type EffectiveConversationWorkspace = {
  lineage: WorkspaceLineageEntity;
  lineages: WorkspaceLineageEntity[];
  bundle?: WorkspaceBundleEntity;
  repositoryPath: string;
  worktreePath: string;
  baseSha: string;
  workspaceFiles?: CompositeWorkspaceFilesState;
};

/** The sole server-side authority for selecting a conversation filesystem root. */
@Injectable()
export class ConversationWorkspaceResolverService {
  private readonly pending = new Map<string, Promise<EffectiveConversationWorkspace | null>>();

  constructor(
    @InjectPinoLogger(ConversationWorkspaceResolverService.name) private readonly logger: PinoLogger,
    @InjectRepository(ConversationEntity) private readonly conversations: Repository<ConversationEntity>,
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    private readonly lineages: WorkspaceLineageRepository,
    private readonly git: WorkspaceGitService,
    @Optional() private readonly workspaceLineages?: WorkspaceLineageService,
    @Optional() private readonly bundles?: WorkspaceBundleRepository,
    @Optional() private readonly compositeWorkspaces?: CompositeWorkspaceProvisionerService,
    @Optional() private readonly compositeWorkspaceFiles?: CompositeWorkspaceFilesService,
  ) {}

  async resolve(conversationId: UUID, expectedProjectId?: UUID): Promise<EffectiveConversationWorkspace | null> {
    // Authorize each caller before sharing an in-flight resolution. Otherwise a
    // caller with a mismatched expected project could reuse a valid promise.
    if (expectedProjectId) {
      const conversation = await this.conversations.findOne({ where: { id: conversationId } });
      if (conversation?.projectId && conversation.projectId !== expectedProjectId) throw new Error('CONVERSATION_PROJECT_MISMATCH');
    }
    const running = this.pending.get(conversationId);
    if (running) return running;
    const promise = this.resolveOnce(conversationId, expectedProjectId).finally(() => this.pending.delete(conversationId));
    this.pending.set(conversationId, promise);
    return promise;
  }

  private async resolveOnce(conversationId: UUID, expectedProjectId?: UUID): Promise<EffectiveConversationWorkspace | null> {
    const conversation = await this.conversations.findOne({ where: { id: conversationId } });
    if (!conversation?.projectId) return null;
    if (expectedProjectId && conversation.projectId !== expectedProjectId) throw new Error('CONVERSATION_PROJECT_MISMATCH');

    const project = await this.projects.findOne({ where: { id: conversation.projectId } });
    if (!project?.localFolderPath || project.localFolderPath === os.homedir()) return null;
    try {
      const projectWorkspace = await inspectGitWorkspace(project.localFolderPath, { fresh: true });
      if (projectWorkspace.kind === GitWorkspaceKind.RepositoryContainer)
        return this.resolveComposite(conversation, project, projectWorkspace.root, projectWorkspace.repositories);
      if (projectWorkspace.kind !== GitWorkspaceKind.SingleRepository || projectWorkspace.repositories[0] !== projectWorkspace.root) return null;
    } catch {
      // Legacy/tests may reference a temporarily unavailable checkout. Preserve the
      // existing Git service error path instead of changing it into a silent no-op.
    }

    const existing = conversation.workspaceLineageId
      ? await this.lineages.findById(conversation.workspaceLineageId)
      : await this.lineages.findByRootConversationId(conversation.id);
    if (existing) {
      if (
        existing.activeWorktreePath &&
        existing.activeBranch &&
        (await this.git.isRegisteredWorktree(existing.repositoryPath, existing.activeWorktreePath, existing.activeBranch))
      ) {
        const session = await this.workspaceLineages?.openWorkspaceSession(existing, existing.activeWorktreePath, existing.activeBranch, existing.baseSha);
        if (session) existing.activeSessionId = session.id;
        return this.toEffective(existing);
      }
      if (existing.activeWorktreePath) {
        const registeredBranch = await this.git.registeredWorktreeBranchForPath(existing.repositoryPath, existing.activeWorktreePath);
        if (registeredBranch) {
          const removed = await this.git.removeCleanWorktree(existing.repositoryPath, existing.activeWorktreePath);
          if (!removed) throw new Error(`Workspace lineage ${existing.id} points to an invalid dirty worktree; it was preserved for manual recovery.`);
        }
      }
      const reopenedBaseSha =
        existing.status === WorkspaceLineageStatus.PROMOTED
          ? await this.git.resolveCommit(existing.repositoryPath, existing.destinationBranch)
          : existing.continuationHeadSha || (await this.git.resolveCommit(existing.repositoryPath, existing.destinationBranch));
      const reopened = await this.git.createConversationWorktree(existing.repositoryPath, conversation.id, reopenedBaseSha);
      const updated = await this.lineages.update(existing.id, {
        baseSha: reopenedBaseSha,
        continuationHeadSha: reopenedBaseSha,
        activeWorktreePath: reopened.path,
        activeBranch: reopened.branch,
        status: WorkspaceLineageStatus.ACTIVE,
        lastMeaningfulActivityAt: new Date(),
        promotionEligibleAt: null,
        promotionError: null,
      });
      if (!updated) throw new Error(`Workspace lineage ${existing.id} disappeared while reopening its worktree.`);
      const session = await this.workspaceLineages?.openWorkspaceSession(updated, reopened.path, reopened.branch, reopenedBaseSha);
      if (session) updated.activeSessionId = session.id;
      return this.toEffective(updated);
    }

    const repositoryPath = await this.git.canonicalRepositoryPath(project.localFolderPath);
    const repositoryHeadSha = await this.git.resolveCommit(repositoryPath);
    const baseSha = await this.git.createSafeCheckpoint(repositoryPath, repositoryHeadSha);
    const destinationBranch = await this.git.currentBranch(repositoryPath);
    if (!destinationBranch) throw new Error(`Project ${project.id} must point to a checked-out Git branch.`);
    const worktree = await this.git.createConversationWorktree(repositoryPath, conversation.id, baseSha);
    // rootTaskId is populated for compatibility with pre-migration SQLite
    // tables where the legacy column is still NOT NULL.
    const lineage = await this.lineages.create({
      projectId: project.id,
      repositoryPath,
      rootConversationId: conversation.id,
      rootTaskId: conversation.linkedTaskId ?? `conversation:${conversation.id}`,
      destinationBranch,
      baseSha,
      continuationHeadSha: baseSha,
      activeWorktreePath: worktree.path,
      activeBranch: worktree.branch,
      status: WorkspaceLineageStatus.ACTIVE,
    });
    await this.conversations.update(conversation.id, { workspaceLineageId: lineage.id });
    const session = await this.workspaceLineages?.openWorkspaceSession(lineage, worktree.path, worktree.branch, baseSha);
    if (session) lineage.activeSessionId = session.id;
    this.logger.info(`Conversation workspace created conversationId=${conversation.id} lineageId=${lineage.id}`);
    return this.toEffective(lineage);
  }

  private toEffective(lineage: WorkspaceLineageEntity): EffectiveConversationWorkspace {
    if (!lineage.activeWorktreePath) throw new Error(`Workspace lineage ${lineage.id} has no active worktree.`);
    return {
      lineage,
      lineages: [lineage],
      repositoryPath: lineage.repositoryPath,
      worktreePath: lineage.activeWorktreePath,
      baseSha: lineage.baseSha,
    };
  }

  private async resolveComposite(
    conversation: ConversationEntity,
    project: ProjectEntity,
    projectRoot: string,
    repositories: string[],
  ): Promise<EffectiveConversationWorkspace> {
    if (!this.bundles || !this.compositeWorkspaces) throw new Error('Composite workspace services are not available.');
    let bundle = conversation.workspaceBundleId
      ? await this.bundles.findById(conversation.workspaceBundleId)
      : await this.bundles.findByRootConversationId(conversation.id);
    if (!bundle) {
      bundle = await this.bundles.create({
        projectId: project.id,
        rootConversationId: conversation.id,
        rootTaskId: conversation.linkedTaskId ?? `conversation:${conversation.id}`,
        sourceRootPath: projectRoot,
        status: WorkspaceBundleStatus.PREPARING,
      });
    }
    try {
      const provisioned = await this.compositeWorkspaces.provision({
        bundleId: bundle.id,
        projectRoot,
        repositories: repositories.map((repositoryPath) => ({ repositoryPath })),
      });
      const workspaceFiles = await this.compositeWorkspaceFiles?.prepare({
        projectRoot,
        workspaceRoot: provisioned.root,
        repositoryRelativePaths: provisioned.manifest.repositories.map((member) => member.repositoryRelativePath),
      });
      const lineages = await this.lineages.findByBundleId(bundle.id);
      const membersByPath = new Map(provisioned.manifest.repositories.map((member) => [member.repositoryRelativePath, member]));
      const unexpected = lineages.find((lineage) => !lineage.repositoryRelativePath || !membersByPath.has(lineage.repositoryRelativePath));
      if (unexpected) {
        throw new Error(`Composite workspace lineage is not present in its manifest: ${unexpected.repositoryRelativePath ?? unexpected.repositoryPath}`);
      }
      const lineagesByPath = new Map(lineages.map((lineage) => [lineage.repositoryRelativePath, lineage]));
      for (const member of provisioned.manifest.repositories) {
        let lineage = lineagesByPath.get(member.repositoryRelativePath);
        if (!lineage) {
          const destinationBranch = await this.git.currentBranch(member.repositoryPath);
          if (!destinationBranch) throw new Error(`Repository ${member.repositoryRelativePath} must point to a checked-out Git branch.`);
          lineage = await this.lineages.create({
            projectId: project.id,
            workspaceBundleId: bundle.id,
            repositoryId: member.repositoryRelativePath,
            repositoryRelativePath: member.repositoryRelativePath,
            repositoryPath: member.repositoryPath,
            rootConversationId: conversation.id,
            rootTaskId: conversation.linkedTaskId ?? `conversation:${conversation.id}`,
            destinationBranch,
            baseSha: member.baseSha,
            continuationHeadSha: member.baseSha,
            activeWorktreePath: member.worktreePath,
            activeBranch: member.branch,
            status: WorkspaceLineageStatus.ACTIVE,
          });
          lineages.push(lineage);
          lineagesByPath.set(member.repositoryRelativePath, lineage);
        }
        if (lineage.repositoryPath !== member.repositoryPath) {
          throw new Error(`Composite workspace lineage repository changed for ${member.repositoryRelativePath}.`);
        }
        lineage.activeWorktreePath = member.worktreePath;
        lineage.activeBranch = member.branch;
        const session = await this.workspaceLineages?.openWorkspaceSession(
          lineage,
          member.worktreePath,
          member.branch,
          lineage.continuationHeadSha || lineage.baseSha,
        );
        if (session) lineage.activeSessionId = session.id;
        await this.lineages.update(lineage.id, {
          activeWorktreePath: member.worktreePath,
          activeBranch: member.branch,
          activeSessionId: lineage.activeSessionId,
          status: WorkspaceLineageStatus.ACTIVE,
        });
      }
      const memberOrder = new Map(provisioned.manifest.repositories.map((member, index) => [member.repositoryRelativePath, index]));
      lineages.sort(
        (left, right) =>
          (memberOrder.get(left.repositoryRelativePath ?? '') ?? Number.MAX_SAFE_INTEGER) -
          (memberOrder.get(right.repositoryRelativePath ?? '') ?? Number.MAX_SAFE_INTEGER),
      );
      bundle =
        (await this.bundles.update(bundle.id, {
          activeCompositeRootPath: provisioned.root,
          status: WorkspaceBundleStatus.ACTIVE,
          preparationError: null,
          lastMeaningfulActivityAt: new Date(),
        })) ?? bundle;
      const primary = lineages[0];
      if (!primary) throw new Error(`Composite workspace ${bundle.id} has no lineages.`);
      await this.conversations.update(conversation.id, { workspaceBundleId: bundle.id, workspaceLineageId: primary.id });
      this.logger.info(`Composite workspace ready conversationId=${conversation.id} bundleId=${bundle.id} repositories=${lineages.length}`);
      return {
        bundle,
        lineage: primary,
        lineages,
        repositoryPath: projectRoot,
        worktreePath: provisioned.root,
        baseSha: primary.baseSha,
        workspaceFiles,
      };
    } catch (error) {
      await this.bundles.update(bundle.id, {
        status: WorkspaceBundleStatus.DEGRADED,
        preparationError: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }
}
