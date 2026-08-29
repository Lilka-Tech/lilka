import { dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ChangeScopeEntity } from '@/server/lilka/change-scopes/domain/entities/change-scope.entity';
import { TigFilesystemContract } from '../contracts/tig-filesystem.contract';
import { TigPrivateGitContract } from '../contracts/tig-private-git.contract';
import { TigRootMemberEntity } from '../entities/tig-root-member.entity';
import { TigSessionEntity } from '../entities/tig-session.entity';
import { TigCheckpointSource, TigSessionStatus } from '../enums/tig.enum';
import { TigCheckpointService } from './tig-checkpoint.service';
import { type TigIntegrationResult, TigIntegrationService } from './tig-integration.service';
import { TigManifestDriverService } from './tig-manifest-driver.service';
import { TigWorkspaceLayoutService } from './tig-workspace-layout.service';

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
    private readonly manifests: TigManifestDriverService,
  ) {}

  async provision(input: {
    projectId: string;
    rootId: string;
    scopeId: string;
    repositoryId: string;
    workspacePath?: string;
    primary?: boolean;
  }): Promise<TigSessionEntity> {
    const member = await this.members.findOneByOrFail({ rootId: input.rootId, repositoryId: input.repositoryId });
    if (!member.currentCheckpointId) throw new Error(`TIG member ${member.id} has no checkpoint.`);
    const checkpoint = await this.checkpoints.findById(member.currentCheckpointId);
    if (!checkpoint) throw new Error(`TIG checkpoint ${member.currentCheckpointId} was not found.`);
    const workspacePath = input.workspacePath ?? this.layout.sessionPath(input.projectId, input.rootId, input.scopeId, input.repositoryId);
    if (member.driver === 'manifest') {
      if (!checkpoint.manifestTreeHash) throw new Error(`Checkpoint manifest ${checkpoint.id} não possui tree hash.`);
      await this.manifests.materialize(await this.manifests.readManifest(checkpoint.manifestTreeHash), workspacePath);
    } else if (!(await this.filesystem.exists(workspacePath))) {
      await this.filesystem.ensureDirectory(dirname(workspacePath));
      await this.privateGit.createDetachedWorktree(member.repositoryPath, workspacePath, checkpoint.checkpointCommitSha);
    }
    return this.adopt({
      projectId: input.projectId,
      rootId: input.rootId,
      scopeId: input.scopeId,
      repositoryId: member.repositoryId,
      repositoryPath: member.repositoryPath,
      repositoryRelativePath: member.repositoryRelativePath,
      workspacePath,
      materializedPath: member.materializedPath,
      driver: member.driver,
      primary: input.primary,
      baseBranch: member.baseBranch,
    });
  }

  async adopt(input: {
    projectId: string;
    rootId: string;
    scopeId: string;
    repositoryId: string;
    repositoryPath: string;
    repositoryRelativePath?: string;
    workspacePath: string;
    materializedPath: string;
    driver?: 'git' | 'manifest';
    executionId?: string;
    primary?: boolean;
    baseBranch?: string | null;
  }): Promise<TigSessionEntity> {
    const existing = await this.sessions.findOneBy({ scopeId: input.scopeId, repositoryId: input.repositoryId });
    if (existing) return existing;
    let member = await this.members.findOneBy({ rootId: input.rootId, repositoryId: input.repositoryId });
    const existingMember = Boolean(member);
    if (!member) {
      member = await this.members.save(
        this.members.create({
          rootId: input.rootId,
          repositoryId: input.repositoryId,
          driver: input.driver ?? 'git',
          repositoryPath: input.repositoryPath,
          repositoryRelativePath: input.repositoryRelativePath ?? '.',
          materializedPath: input.materializedPath,
        }),
      );
    }
    let baseCheckpointId = member.currentCheckpointId ?? null;
    if (!baseCheckpointId) {
      const checkpoint =
        member.driver === 'manifest'
          ? await this.checkpoints.createManifest({
              rootId: input.rootId,
              rootMemberId: member.id,
              repositoryId: input.repositoryId,
              manifestTreeHash: (await this.manifests.capture(input.workspacePath)).treeHash,
              source: TigCheckpointSource.MIGRATION,
              executionId: input.executionId,
            })
          : await this.checkpoints.capture({
              cwd: input.workspacePath,
              rootId: input.rootId,
              rootMemberId: member.id,
              repositoryId: input.repositoryId,
              source: TigCheckpointSource.MIGRATION,
              executionId: input.executionId,
            });
      baseCheckpointId = checkpoint.id;
      member.currentCheckpointId = checkpoint.id;
      await this.members.save(member);
    }
    member = await this.layout.ensureRootMaterialized(input.projectId, member);
    if (existingMember && baseCheckpointId && member.driver === 'git') {
      const baseCheckpoint = await this.checkpoints.findById(baseCheckpointId);
      if (baseCheckpoint) await this.privateGit.materializeCheckpoint(input.workspacePath, baseCheckpoint.checkpointCommitSha);
    }
    const session = await this.sessions.save(
      this.sessions.create({
        rootId: input.rootId,
        rootMemberId: member.id,
        scopeId: input.scopeId,
        repositoryId: input.repositoryId,
        driver: member.driver,
        workspacePath: input.workspacePath,
        baseCheckpointId,
        currentCheckpointId: baseCheckpointId,
        status: TigSessionStatus.ACTIVE,
        baseBranch: input.baseBranch ?? member.baseBranch ?? null,
      }),
    );
    if (input.primary !== false) {
      await this.scopes.update(input.scopeId, {
        tigRootId: input.rootId,
        tigSessionId: session.id,
        rootCheckpointId: baseCheckpointId,
        currentCheckpointId: baseCheckpointId,
      });
    }
    return session;
  }

  async captureAndIntegrate(input: {
    scopeId: string;
    repositoryId: string;
    executionId?: string;
    attemptId?: string;
  }): Promise<TigIntegrationResult & { checkpointId: string; checkpointCommitSha: string; gitHeadSha: string | null }> {
    const session = await this.sessions.findOneByOrFail({ scopeId: input.scopeId, repositoryId: input.repositoryId });
    if (session.driver === 'manifest') return this.captureManifestAndIntegrate(session, input);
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
      results.push({
        repositoryId: session.repositoryId,
        result: await this.captureAndIntegrate({ scopeId, repositoryId: session.repositoryId, executionId }),
      });
    }
    return results;
  }

  getCheckpoint(id: string) {
    return this.checkpoints.findById(id);
  }

  private async captureManifestAndIntegrate(session: TigSessionEntity, input: { executionId?: string; attemptId?: string }) {
    const siblings = await this.members.find({ where: { rootId: session.rootId } });
    const excluded = siblings
      .filter((member) => member.driver === 'git')
      .map((member) => member.repositoryRelativePath)
      .filter((path) => path !== '.');
    const incomingManifest = await this.manifests.capture(session.workspacePath, excluded);
    const incoming = await this.checkpoints.createManifest({
      rootId: session.rootId,
      rootMemberId: session.rootMemberId,
      scopeId: session.scopeId,
      sessionId: session.id,
      repositoryId: session.repositoryId,
      parentCheckpointId: session.currentCheckpointId ?? session.baseCheckpointId,
      manifestTreeHash: incomingManifest.treeHash,
      source: TigCheckpointSource.SCOPE,
      executionId: input.executionId,
      attemptId: input.attemptId,
    });
    const member = await this.members.findOneByOrFail({ id: session.rootMemberId });
    const expected = session.baseCheckpointId;
    let integrated = incoming;
    if (member.currentCheckpointId !== expected) {
      const [base, current] = await Promise.all([this.checkpoints.findById(expected), this.checkpoints.findById(member.currentCheckpointId ?? '')]);
      if (!base?.manifestTreeHash || !current?.manifestTreeHash) throw new Error('Estado manifest TIG inconsistente.');
      const merged = await this.manifests.merge(
        await this.manifests.readManifest(base.manifestTreeHash),
        await this.manifests.readManifest(current.manifestTreeHash),
        incomingManifest,
      );
      if (!merged.manifest) {
        await this.sessions.update(session.id, { currentCheckpointId: incoming.id, status: TigSessionStatus.CONFLICTED });
        return {
          integrated: false,
          duplicate: false,
          conflicted: true,
          checkpointId: incoming.id,
          checkpointCommitSha: incoming.checkpointCommitSha,
          gitHeadSha: null,
        };
      }
      integrated = await this.checkpoints.createManifest({
        rootId: session.rootId,
        rootMemberId: session.rootMemberId,
        repositoryId: session.repositoryId,
        parentCheckpointId: member.currentCheckpointId,
        manifestTreeHash: merged.manifest.treeHash,
        source: TigCheckpointSource.INTEGRATION,
        executionId: input.executionId,
      });
    }
    const updated = await this.members
      .createQueryBuilder()
      .update()
      .set({ currentCheckpointId: integrated.id, integrationError: null })
      .where('id = :id AND currentCheckpointId = :expected', { id: member.id, expected: member.currentCheckpointId })
      .execute();
    if (!updated.affected) return this.captureManifestAndIntegrate(session, input);
    await this.manifests.materialize(await this.manifests.readManifest(integrated.manifestTreeHash!), member.materializedPath);
    await this.sessions.update(session.id, { baseCheckpointId: integrated.id, currentCheckpointId: integrated.id, status: TigSessionStatus.ACTIVE });
    return {
      integrated: true,
      duplicate: false,
      conflicted: false,
      checkpointId: integrated.id,
      checkpointCommitSha: integrated.checkpointCommitSha,
      gitHeadSha: null,
    };
  }
}
