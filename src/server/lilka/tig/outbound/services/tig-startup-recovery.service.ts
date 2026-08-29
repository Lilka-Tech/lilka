import { existsSync } from 'node:fs';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { TigCheckpointEntity } from '../../domain/entities/tig-checkpoint.entity';
import { TigGitOperationEntity } from '../../domain/entities/tig-git-operation.entity';
import { TigRootMemberEntity } from '../../domain/entities/tig-root-member.entity';
import { TigSessionEntity } from '../../domain/entities/tig-session.entity';
import { TigGitOperationStatus, TigMemberStatus, TigSessionStatus } from '../../domain/enums/tig.enum';
import { TigPrivateRefRetentionService } from '../../domain/services/tig-private-ref-retention.service';
import { TigSessionProvisioningService } from '../../domain/services/tig-session-provisioning.service';
import { TigMigrationSeed } from '../seed/tig-migration.seed';

@Injectable()
export class TigStartupRecoveryService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(TigCheckpointEntity) private readonly checkpoints: Repository<TigCheckpointEntity>,
    @InjectRepository(TigGitOperationEntity) private readonly operations: Repository<TigGitOperationEntity>,
    @InjectRepository(TigRootMemberEntity) private readonly members: Repository<TigRootMemberEntity>,
    @InjectRepository(TigSessionEntity) private readonly sessions: Repository<TigSessionEntity>,
    private readonly retention: TigPrivateRefRetentionService,
    private readonly provisioning: TigSessionProvisioningService,
    private readonly migration: TigMigrationSeed,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.migration.ensureApplied();
    await this.recoverMissingSessions();
    await this.operations.update({ status: TigGitOperationStatus.RUNNING }, {
      status: TigGitOperationStatus.FAILED,
      error: 'Interrupted by application restart; the pre-operation TIG checkpoint remains recoverable.',
    });
    for (const session of await this.sessions.find()) {
      if (!existsSync(session.workspacePath)) await this.sessions.update(session.id, { status: TigSessionStatus.FAILED });
    }
    for (const member of await this.members.find()) {
      if (!member.currentCheckpointId) continue;
      const checkpoint = await this.checkpoints.findOneBy({ id: member.currentCheckpointId });
      if (!checkpoint || !existsSync(member.repositoryPath)) {
        await this.members.update(member.id, { status: TigMemberStatus.FAILED, integrationError: 'TIG checkpoint or repository is unavailable during startup recovery.' });
        continue;
      }
      if (member.driver === 'manifest') continue;
      const present = await ExecHelper.execFile('git', ['show-ref', '--verify', '--quiet', checkpoint.privateRef], { cwd: member.repositoryPath, timeout: 10_000 });
      if (present.exitCode !== 0) {
        const restored = await ExecHelper.execFile('git', ['update-ref', checkpoint.privateRef, checkpoint.checkpointCommitSha], { cwd: member.repositoryPath, timeout: 10_000 });
        if (restored.exitCode !== 0) await this.members.update(member.id, { status: TigMemberStatus.FAILED, integrationError: 'Unable to restore the private TIG ref.' });
      }
    }
    for (const repositoryPath of new Set((await this.members.find()).filter((member) => member.driver === 'git').map((member) => member.repositoryPath).filter((path) => existsSync(path)))) {
      await this.retention.pruneUnreferenced(repositoryPath);
    }
  }

  private async recoverMissingSessions(): Promise<void> {
    const rows = await this.dataSource.query(`SELECT cs.id scopeId, cs.projectId, cs.tigRootId rootId,
      csr.workspacePath, csr.repositoryPath, csr.repositoryId, csr.repositoryRelativePath
      FROM change_scope_entity cs
      JOIN change_scope_repository_entity csr ON csr.scopeId = cs.id
      WHERE cs.tigRootId IS NOT NULL AND csr.workspacePath IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM tig_session_entity ts WHERE ts.scopeId = cs.id AND ts.repositoryId = csr.repositoryId)
        AND cs.status IN ('active','quiescent','review_pending','integration_pending','integrating','conflicted')`) as Array<Record<string, string | null>>;
    const primaryScopes = new Set<string>();
    for (const row of rows) {
      if (!row.projectId || !row.rootId || !row.scopeId || !row.repositoryId || !row.repositoryPath || !row.workspacePath || !existsSync(row.workspacePath)) continue;
      await this.provisioning.adopt({
        projectId: row.projectId, rootId: row.rootId, scopeId: row.scopeId, repositoryId: row.repositoryId,
        repositoryPath: row.repositoryPath, repositoryRelativePath: row.repositoryRelativePath ?? '.',
        workspacePath: row.workspacePath, materializedPath: row.repositoryPath,
        executionId: `startup-recovery:${row.scopeId}`, primary: !primaryScopes.has(row.scopeId),
      });
      primaryScopes.add(row.scopeId);
    }
  }
}
