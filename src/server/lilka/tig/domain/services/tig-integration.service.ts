import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TigPrivateGitContract } from '../contracts/tig-private-git.contract';
import { TigCheckpointEntity } from '../entities/tig-checkpoint.entity';
import { TigRootMemberEntity } from '../entities/tig-root-member.entity';
import { TigRootEntity } from '../entities/tig-root.entity';
import { TigSessionEntity } from '../entities/tig-session.entity';
import { TigCheckpointSource, TigMemberStatus, TigRootStatus, TigSessionStatus } from '../enums/tig.enum';
import { TigCheckpointService } from './tig-checkpoint.service';
import { TigWorkspaceLayoutService } from './tig-workspace-layout.service';

export type TigIntegrationResult = { integrated: boolean; duplicate: boolean; conflicted: boolean; checkpointId?: string; conflicts?: string[] };

@Injectable()
export class TigIntegrationService {
  private readonly queues = new Map<string, Promise<unknown>>();
  constructor(
    @InjectRepository(TigRootEntity) private readonly roots: Repository<TigRootEntity>,
    @InjectRepository(TigRootMemberEntity) private readonly members: Repository<TigRootMemberEntity>,
    @InjectRepository(TigSessionEntity) private readonly sessions: Repository<TigSessionEntity>,
    @InjectRepository(TigCheckpointEntity) private readonly checkpoints: Repository<TigCheckpointEntity>,
    private readonly checkpointService: TigCheckpointService,
    private readonly layout: TigWorkspaceLayoutService,
    private readonly git: TigPrivateGitContract,
  ) {}

  async integrate(sessionId: string, incomingCheckpointId: string): Promise<TigIntegrationResult> {
    const session = await this.sessions.findOneByOrFail({ id: sessionId });
    // CAS is scoped to the Root member, not to a session. Two conversations
    // targeting the same repository must enter the same local queue.
    const queueKey = session.rootMemberId;
    const previous = this.queues.get(queueKey) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => this.integrateSerialized(sessionId, incomingCheckpointId));
    this.queues.set(queueKey, next);
    return next.finally(() => { if (this.queues.get(queueKey) === next) this.queues.delete(queueKey); });
  }

  private async integrateSerialized(sessionId: string, incomingCheckpointId: string): Promise<TigIntegrationResult> {
    const session = await this.sessions.findOneByOrFail({ id: sessionId });
    const member = await this.members.findOneByOrFail({ id: session.rootMemberId });
    const root = await this.roots.findOneByOrFail({ id: session.rootId });
    if (member.currentCheckpointId === incomingCheckpointId) return { integrated: true, duplicate: true, conflicted: false, checkpointId: incomingCheckpointId };
    const [base, incoming, current] = await Promise.all([
      this.checkpoints.findOneByOrFail({ id: session.baseCheckpointId }),
      this.checkpoints.findOneByOrFail({ id: incomingCheckpointId }),
      member.currentCheckpointId ? this.checkpoints.findOneBy({ id: member.currentCheckpointId }) : Promise.resolve(null),
    ]);
    let treeSha = incoming.treeSha;
    if (current && current.id !== base.id) {
      const merge = await this.git.mergeTrees(member.repositoryPath, base.checkpointCommitSha, current.checkpointCommitSha, incoming.checkpointCommitSha);
      if (!merge.treeSha) {
        await this.markConflict(root, member, session, merge.conflicts);
        return { integrated: false, duplicate: false, conflicted: true, conflicts: merge.conflicts };
      }
      treeSha = merge.treeSha;
    }
    const expectedId = member.currentCheckpointId ?? null;
    const rootCheckpoint = await this.checkpointService.createFromTree({
      cwd: member.repositoryPath,
      rootId: root.id,
      rootMemberId: member.id,
      repositoryId: member.repositoryId,
      treeSha,
      gitHeadSha: incoming.gitHeadSha,
      parentCheckpointId: current?.id ?? base.id,
      mergeParentCheckpointId: incoming.id,
      source: TigCheckpointSource.ROOT,
      executionId: incoming.executionId,
      attemptId: incoming.attemptId,
    });
    const update = await this.members.createQueryBuilder().update().set({
      currentCheckpointId: rootCheckpoint.id,
      status: TigMemberStatus.ACTIVE,
      integrationError: null,
    }).where('id = :id', { id: member.id })
      .andWhere(expectedId ? 'currentCheckpointId = :expectedId' : 'currentCheckpointId IS NULL', { expectedId })
      .execute();
    // Another process may still win the database CAS. The private ref created
    // above is recoverable but cannot be reused as the new expected base, so
    // report an explicit retryable result instead of recursing with divergent
    // ref/database state.
    if (update.affected !== 1) {
      await this.sessions.update(session.id, { status: TigSessionStatus.ACTIVE });
      throw new Error(`TIG_CAS_RETRY_REQUIRED:${session.id}:${incomingCheckpointId}`);
    }
    const materialized = await this.layout.ensureRootMaterialized(root.projectId, { ...member, currentCheckpointId: rootCheckpoint.id });
    await this.git.materializeCheckpoint(materialized.materializedPath, rootCheckpoint.checkpointCommitSha);
    await this.sessions.update(session.id, { currentCheckpointId: incoming.id, status: TigSessionStatus.ACTIVE });
    await this.roots.update(root.id, { status: TigRootStatus.ACTIVE, integrationError: null });
    return { integrated: true, duplicate: false, conflicted: false, checkpointId: rootCheckpoint.id };
  }

  private async markConflict(root: TigRootEntity, member: TigRootMemberEntity, session: TigSessionEntity, conflicts: string[]): Promise<void> {
    const message = conflicts.join('\n').slice(0, 4000) || 'TIG three-way merge conflict';
    await Promise.all([
      this.roots.update(root.id, { status: TigRootStatus.CONFLICTED, integrationError: message }),
      this.members.update(member.id, { status: TigMemberStatus.CONFLICTED, integrationError: message }),
      this.sessions.update(session.id, { status: TigSessionStatus.CONFLICTED }),
    ]);
  }
}
