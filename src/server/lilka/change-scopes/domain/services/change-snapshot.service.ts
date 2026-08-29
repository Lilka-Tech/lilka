import { createHash } from 'node:crypto';
import { Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DiffParserService } from '@/server/lilka/conversation-changes/domain/services/diff-parser.service';
import { TigWorkspaceGitReaderService } from '@/server/lilka/tig/domain/services/tig-workspace-git-reader.service';
import { ChangeScopeEntity } from '../entities/change-scope.entity';
import type { ChangeScopeRepositoryEntity } from '../entities/change-scope-repository.entity';
import { ChangeSnapshotEntity } from '../entities/change-snapshot.entity';
import { ChangeScopeEventType, ChangeScopeFreshness } from '../enums/change-scope.enum';
import { ChangeBaselineManifestRepository } from '../repositories/change-baseline-manifest.repository';
import { ChangeScopeRepository } from '../repositories/change-scope.repository';
import { ChangeScopeRepositoryRepository } from '../repositories/change-scope-repository.repository';
import { ChangeSnapshotRepository } from '../repositories/change-snapshot.repository';
import { ChangeScopeEventService } from './change-scope-event.service';
import { HashManifestService } from './hash-manifest.service';
import { ProjectAutoIntegrationService } from './project-auto-integration.service';

@Injectable()
export class ChangeSnapshotService {
  private readonly queues = new Map<string, Promise<void>>();

  constructor(
    private readonly scopes: ChangeScopeRepository,
    private readonly scopeRepositories: ChangeScopeRepositoryRepository,
    private readonly snapshots: ChangeSnapshotRepository,
    private readonly git: TigWorkspaceGitReaderService,
    private readonly diffParser: DiffParserService,
    private readonly events: ChangeScopeEventService,
    @Optional() private readonly hashManifest?: HashManifestService,
    @Optional() private readonly baselineManifests?: ChangeBaselineManifestRepository,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  async capture(
    scopeId: string,
    options?: { executionId?: string | null; attemptId?: string | null; validationSummary?: string | null },
  ): Promise<ChangeSnapshotEntity> {
    let snapshot!: ChangeSnapshotEntity;
    await this.runExclusive(scopeId, async () => {
      const scope = await this.scopes.findById(scopeId);
      if (!scope) throw new Error(`Change scope ${scopeId} not found.`);
      const repositories = await this.scopeRepositories.findByScopeId(scopeId);
      if (repositories.length) {
        const existingAggregate = await this.snapshots.findByScopeAndVersion(scope.id, scope.changeVersion);
        if (existingAggregate && repositories.every((repository) => repository.freshness === ChangeScopeFreshness.LIVE)) {
          snapshot = existingAggregate;
          return;
        }
        const results = await Promise.allSettled(repositories.map((repository) => this.captureRepository(scopeId, repository, options)));
        const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
        if (failures.length) {
          const message = failures.map((failure) => (failure.reason instanceof Error ? failure.reason.message : String(failure.reason))).join('; ');
          await this.scopes.update(scopeId, { freshness: ChangeScopeFreshness.FAILED, statusReason: message });
          throw new Error(`Failed to capture ${failures.length} repository snapshot(s): ${message}`);
        }
        const repositorySnapshots = results.map((result) => (result as PromiseFulfilledResult<ChangeSnapshotEntity>).value);
        const changes = repositorySnapshots.flatMap((item) => item.changes ?? []);
        snapshot = await this.snapshots.create({
          scopeId,
          version: scope.changeVersion,
          baseSha: createHash('sha256')
            .update(repositorySnapshots.map((item) => `${item.repositoryId}:${item.baseSha}`).join('\0'))
            .digest('hex'),
          headSha: null,
          diffHash: createHash('sha256')
            .update(repositorySnapshots.map((item) => item.diffHash).join('\0'))
            .digest('hex'),
          changes,
          changedFiles: changes.map((change) => change.workspaceRelativePath ?? change.path),
          executionId: options?.executionId ?? null,
          attemptId: options?.attemptId ?? null,
          validationSummary: options?.validationSummary ?? null,
        });
        await this.scopes.update(scopeId, { latestSnapshotId: snapshot.id, freshness: this.aggregateFreshness(repositories), statusReason: null });
        await this.notifyAutoIntegration(scope, snapshot);
        return;
      }
      if (scope.workspaceDriver === 'hash_manifest') {
        if (!scope.workspacePath) throw new Error(`Change scope ${scopeId} has no physical workspace.`);
        if (!this.hashManifest || !this.baselineManifests) throw new Error(`Hash manifest services unavailable for scope ${scopeId}.`);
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
          const baseline = await this.baselineManifests.findByScopeId(scopeId);
          if (!baseline) throw new Error(`No baseline manifest found for scope ${scopeId}.`);
          const changes = await this.hashManifest.computeChanges(scope.workspacePath, baseline.manifest);
          const diffHash = createHash('sha256')
            .update(changes.map((c) => `${c.path}:${c.status}:${c.hunks.length}:${c.hunks.map((h) => h.lines.length).join(',')}`).join('\0'))
            .digest('hex');
          snapshot = await this.snapshots.create({
            scopeId,
            version: scope.changeVersion,
            baseSha: scope.baseSha,
            headSha: null,
            diffHash,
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
          await this.notifyAutoIntegration(scope, snapshot);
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
        return;
      }
      if (!scope.workspacePath) throw new Error(`Change scope ${scopeId} has no physical workspace.`);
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
        await this.notifyAutoIntegration(scope, snapshot);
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

  private async notifyAutoIntegration(scope: ChangeScopeEntity, snapshot: ChangeSnapshotEntity): Promise<void> {
    try {
      const autoIntegration = this.moduleRef?.get(ProjectAutoIntegrationService, { strict: false });
      await autoIntegration?.onScopeSnapshotCaptured(scope, snapshot);
    } catch {
      // Live sync is best-effort and must not break snapshot capture.
    }
  }

  private async captureRepository(
    scopeId: string,
    repository: ChangeScopeRepositoryEntity,
    options?: { executionId?: string | null; attemptId?: string | null; validationSummary?: string | null },
  ): Promise<ChangeSnapshotEntity> {
    const existing = await this.snapshots.findByRepositoryAndVersion(repository.id, repository.changeVersion);
    if (existing) return existing;
    if (!repository.workspacePath) throw new Error(`Repository scope ${repository.id} has no physical workspace.`);
    try {
      const diff = await this.git.diffIncludingUntracked(repository.workspacePath, repository.baseSha);
      const changes = this.diffParser.parse(diff).map((change) => ({
        ...change,
        repositoryId: repository.repositoryId,
        repositoryRelativePath: repository.repositoryRelativePath,
        workspaceRelativePath: [repository.repositoryRelativePath === '.' ? '' : repository.repositoryRelativePath, change.path].filter(Boolean).join('/'),
      }));
      const snapshot = await this.snapshots.create({
        scopeId,
        repositoryScopeId: repository.id,
        repositoryId: repository.repositoryId,
        repositoryRelativePath: repository.repositoryRelativePath,
        version: repository.changeVersion,
        baseSha: repository.baseSha,
        headSha: repository.headSha ?? null,
        diffHash: createHash('sha256')
          .update(`${repository.repositoryId}\0${repository.baseSha}\0${repository.headSha ?? ''}\0${diff}`)
          .digest('hex'),
        changes,
        changedFiles: changes.map((change) => change.path),
        executionId: options?.executionId ?? null,
        attemptId: options?.attemptId ?? null,
        validationSummary: options?.validationSummary ?? null,
      });
      await this.scopeRepositories.update(repository.id, {
        latestSnapshotId: snapshot.id,
        freshness: ChangeScopeFreshness.LIVE,
        statusReason: null,
      });
      repository.freshness = ChangeScopeFreshness.LIVE;
      return snapshot;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      repository.freshness = ChangeScopeFreshness.FAILED;
      repository.statusReason = message;
      await this.scopeRepositories.update(repository.id, { freshness: ChangeScopeFreshness.FAILED, statusReason: message });
      throw error;
    }
  }

  private aggregateFreshness(repositories: ChangeScopeRepositoryEntity[]): ChangeScopeFreshness {
    if (repositories.some((repository) => repository.freshness === ChangeScopeFreshness.FAILED)) return ChangeScopeFreshness.FAILED;
    if (repositories.some((repository) => repository.freshness === ChangeScopeFreshness.STALE)) return ChangeScopeFreshness.STALE;
    if (repositories.some((repository) => repository.freshness === ChangeScopeFreshness.RECONCILING)) return ChangeScopeFreshness.RECONCILING;
    return ChangeScopeFreshness.LIVE;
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
