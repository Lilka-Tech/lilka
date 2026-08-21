import * as os from 'node:os';
import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { WorkspaceLineageEntity } from '../entities/workspace-lineage.entity';
import { WorkspaceLineageStatus } from '../enums/workspace-lineage.enum';
import { WorkspaceLineageRepository } from '../repositories/workspace-lineage.repository';
import { WorkspaceGitService } from './workspace-git.service';
import { WorkspaceLineageService } from './workspace-lineage.service';

export type EffectiveConversationWorkspace = {
  lineage: WorkspaceLineageEntity;
  repositoryPath: string;
  worktreePath: string;
  baseSha: string;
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
  ) {}

  async resolve(conversationId: UUID, expectedProjectId?: UUID): Promise<EffectiveConversationWorkspace | null> {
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
      repositoryPath: lineage.repositoryPath,
      worktreePath: lineage.activeWorktreePath,
      baseSha: lineage.baseSha,
    };
  }
}
