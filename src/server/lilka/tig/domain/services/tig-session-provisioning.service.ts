import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { TigRootMemberEntity } from '../entities/tig-root-member.entity';
import { TigSessionEntity } from '../entities/tig-session.entity';
import { TigCheckpointSource, TigSessionStatus } from '../enums/tig.enum';
import { TigCheckpointService } from './tig-checkpoint.service';
import { TigWorkspaceLayoutService } from './tig-workspace-layout.service';
import { TigIntegrationService, type TigIntegrationResult } from './tig-integration.service';
import { TigPrivateGitContract } from '../contracts/tig-private-git.contract';
import { TigFilesystemContract } from '../contracts/tig-filesystem.contract';
import { dirname } from 'node:path';

@Injectable()
export class TigSessionProvisioningService {
  constructor(
    @InjectRepository(TigRootMemberEntity) private readonly members: Repository<TigRootMemberEntity>,
    @InjectRepository(TigSessionEntity) private readonly sessions: Repository<TigSessionEntity>,
    @InjectRepository(ChangeScopeEntity) private readonly scopes: Repository<ChangeScopeEntity>,
    private readonly checkpoints: TigCheckpointService,
    private readonly layout: TigWorkspaceLayoutService,
    private readonly integration: TigIntegrationService,
    private readonly privateGit: TigPrivateGitContract,
    private readonly filesystem: TigFilesystemContract,
  ) {}

  async provision(input: {
    projectId: string; rootId: string; scopeId: string; repositoryId: string; workspacePath?: string; primary?: boolean;
  }): Promise<TigSessionEntity> {
    const member = await this.members.findOneByOrFail({ rootId: input.rootId, repositoryId: input.repositoryId });
    if (!member.currentCheckpointId) throw new Error(`TIG member ${member.id} has no checkpoint.`);
    const checkpoint = await this.checkpoints.findById(member.currentCheckpointId);
    if (!checkpoint) throw new Error(`TIG checkpoint ${member.currentCheckpointId} was not found.`);
    const workspacePath = input.workspacePath ?? this.layout.sessionPath(input.projectId, input.rootId, input.scopeId, input.repositoryId);
    if (!(await this.filesystem.exists(workspacePath))) {
      await this.filesystem.ensureDirectory(dirname(workspacePath));
      await this.privateGit.createDetachedWorktree(member.repositoryPath, workspacePath, checkpoint.checkpointCommitSha);
    }
    return this.adopt({
      projectId: input.projectId, rootId: input.rootId, scopeId: input.scopeId, repositoryId: member.repositoryId,
      repositoryPath: member.repositoryPath, repositoryRelativePath: member.repositoryRelativePath,
      workspacePath, materializedPath: member.materializedPath, legacyWorkspaceRootId: member.legacyWorkspaceRootId,
      primary: input.primary,
    });
  }

  async adopt(input: {
    projectId: string; rootId: string; scopeId: string; repositoryId: string; repositoryPath: string; repositoryRelativePath?: string;
    workspacePath: string; materializedPath: string; legacyWorkspaceRootId?: string | null; executionId?: string; primary?: boolean;
  }): Promise<TigSessionEntity> {
    const existing = await this.sessions.findOneBy({ scopeId: input.scopeId, repositoryId: input.repositoryId });
    if (existing) return existing;
    let member = await this.members.findOneBy({ rootId: input.rootId, repositoryId: input.repositoryId });
    const existingMember = Boolean(member);
    if (!member) {
      member = await this.members.save(this.members.create({
        rootId: input.rootId, repositoryId: input.repositoryId, repositoryPath: input.repositoryPath,
        repositoryRelativePath: input.repositoryRelativePath ?? '.', materializedPath: input.materializedPath,
        legacyWorkspaceRootId: input.legacyWorkspaceRootId ?? null,
      }));
    }
    let baseCheckpointId = member.currentCheckpointId ?? null;
    if (!baseCheckpointId) {
      const checkpoint = await this.checkpoints.capture({
        cwd: input.workspacePath, rootId: input.rootId, rootMemberId: member.id, repositoryId: input.repositoryId,
        source: TigCheckpointSource.MIGRATION, executionId: input.executionId,
      });
      baseCheckpointId = checkpoint.id;
      member.currentCheckpointId = checkpoint.id;
      await this.members.save(member);
    }
    member = await this.layout.ensureRootMaterialized(input.projectId, member);
    if (existingMember && baseCheckpointId) {
      const baseCheckpoint = await this.checkpoints.findById(baseCheckpointId);
      if (baseCheckpoint) await this.privateGit.materializeCheckpoint(input.workspacePath, baseCheckpoint.checkpointCommitSha);
    }
    const session = await this.sessions.save(this.sessions.create({
      rootId: input.rootId, rootMemberId: member.id, scopeId: input.scopeId, repositoryId: input.repositoryId,
      workspacePath: input.workspacePath, baseCheckpointId, currentCheckpointId: baseCheckpointId, status: TigSessionStatus.ACTIVE,
    }));
    if (input.primary !== false) {
      await this.scopes.update(input.scopeId, {
        tigRootId: input.rootId, tigSessionId: session.id, rootCheckpointId: baseCheckpointId, currentCheckpointId: baseCheckpointId,
      });
    }
    return session;
  }

  async captureAndIntegrate(input: { scopeId: string; repositoryId: string; executionId?: string; attemptId?: string }): Promise<TigIntegrationResult & { checkpointId: string; checkpointCommitSha: string; gitHeadSha: string | null }> {
    const session = await this.sessions.findOneByOrFail({ scopeId: input.scopeId, repositoryId: input.repositoryId });
    const checkpoint = await this.checkpoints.capture({
      cwd: session.workspacePath,
      rootId: session.rootId,
      rootMemberId: session.rootMemberId,
      scopeId: session.scopeId,
      sessionId: session.id,
      repositoryId: session.repositoryId,
      parentCheckpointId: session.currentCheckpointId ?? session.baseCheckpointId,
      source: TigCheckpointSource.SCOPE,
      executionId: input.executionId,
      attemptId: input.attemptId,
    });
    await this.sessions.update(session.id, { currentCheckpointId: checkpoint.id });
    const result = await this.integration.integrate(session.id, checkpoint.id);
    return { ...result, checkpointId: checkpoint.id, checkpointCommitSha: checkpoint.checkpointCommitSha, gitHeadSha: checkpoint.gitHeadSha ?? null };
  }

  async captureScopeAndIntegrate(scopeId: string, executionId?: string): Promise<Array<{ repositoryId: string; result: TigIntegrationResult }>> {
    const sessions = await this.sessions.find({ where: { scopeId }, order: { repositoryId: 'ASC' } });
    const results: Array<{ repositoryId: string; result: TigIntegrationResult }> = [];
    for (const session of sessions) {
      results.push({ repositoryId: session.repositoryId, result: await this.captureAndIntegrate({ scopeId, repositoryId: session.repositoryId, executionId }) });
    }
    return results;
  }

  getCheckpoint(id: string) { return this.checkpoints.findById(id); }
}
