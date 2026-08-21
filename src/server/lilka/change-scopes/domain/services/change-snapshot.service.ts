import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DiffParserService } from '@/server/lilka/conversation-changes/domain/services/diff-parser.service';
import { WorkspaceGitService } from '@/server/lilka/workspace-lineages/domain/services/workspace-git.service';
import { ChangeSnapshotEntity } from '../entities/change-snapshot.entity';
import { ChangeScopeEventType, ChangeScopeFreshness } from '../enums/change-scope.enum';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
import { ChangeSnapshotRepository } from '../repositories/change-snapshot.repository';
import { ChangeScopeEventService } from './change-scope-event.service';

@Injectable()
export class ChangeSnapshotService {
  private readonly queues = new Map<string, Promise<void>>();

  constructor(
    private readonly scopes: ChangeScopeRepository,
    private readonly snapshots: ChangeSnapshotRepository,
    private readonly git: WorkspaceGitService,
    private readonly diffParser: DiffParserService,
    private readonly events: ChangeScopeEventService,
  ) {}

  async capture(
    scopeId: string,
    options?: { executionId?: string | null; attemptId?: string | null; validationSummary?: string | null },
  ): Promise<ChangeSnapshotEntity> {
    let snapshot!: ChangeSnapshotEntity;
    await this.runExclusive(scopeId, async () => {
      const scope = await this.scopes.findById(scopeId);
      if (!scope?.workspacePath) throw new Error(`Change scope ${scopeId} has no physical workspace.`);
      const existing = await this.snapshots.findByScopeAndVersion(scope.id, scope.changeVersion);
      if (existing) {
        snapshot = existing;
        return;
      }
      await this.events.publish({
        projectId: scope.projectId,
        scopeId,
        type: ChangeScopeEventType.SNAPSHOT_STARTED,
        idempotencyKey: `snapshot-started:${scopeId}:${scope.changeVersion}`,
        payload: { changeVersion: scope.changeVersion },
      });
      try {
        const diff = await this.git.diffIncludingUntracked(scope.workspacePath, scope.baseSha);
        const changes = this.diffParser.parse(diff);
        snapshot = await this.snapshots.create({
          scopeId,
          version: scope.changeVersion,
          baseSha: scope.baseSha,
          headSha: scope.headSha ?? null,
          diffHash: createHash('sha256')
            .update(`${scope.baseSha}\0${scope.headSha ?? ''}\0${diff}`)
            .digest('hex'),
          changes,
          changedFiles: changes.map((change) => change.path),
          executionId: options?.executionId ?? null,
          attemptId: options?.attemptId ?? null,
          validationSummary: options?.validationSummary ?? null,
        });
        await this.scopes.update(scopeId, { latestSnapshotId: snapshot.id, freshness: ChangeScopeFreshness.LIVE, statusReason: null });
        await this.events.publish({
          projectId: scope.projectId,
          scopeId,
          type: ChangeScopeEventType.SNAPSHOT_COMPLETED,
          idempotencyKey: `snapshot-completed:${snapshot.id}`,
          payload: { snapshotId: snapshot.id, changeVersion: snapshot.version, fileCount: changes.length, diffHash: snapshot.diffHash },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.scopes.update(scopeId, { freshness: ChangeScopeFreshness.FAILED, statusReason: message });
        await this.events.publish({
          projectId: scope.projectId,
          scopeId,
          type: ChangeScopeEventType.SNAPSHOT_FAILED,
          idempotencyKey: `snapshot-failed:${scopeId}:${scope.changeVersion}:${createHash('sha1').update(message).digest('hex')}`,
          payload: { changeVersion: scope.changeVersion, error: message },
        });
        throw error;
      }
    });
    return snapshot;
  }

  private async runExclusive(scopeId: string, operation: () => Promise<void>): Promise<void> {
    const previous = this.queues.get(scopeId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => current);
    this.queues.set(scopeId, tail);
    await previous.catch(() => undefined);
    try {
      await operation();
    } finally {
      release();
      if (this.queues.get(scopeId) === tail) this.queues.delete(scopeId);
    }
  }
}
