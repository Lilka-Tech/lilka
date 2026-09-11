import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, IsNull } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { runSerializedTransaction, serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistoryDeletionEntity } from '../entities/history-deletion.entity';
import { HistorySettingEntity } from '../entities/history-setting.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import type { HistorySourceReference } from '../history.types';
import { CurationAuthoritySchema, HistoryPolicySchema, sameCurationAuthority } from '../history.types';
import { MemoryStoreScopeType } from '../memory-runtime.types';
import { type ReassessmentDecisionInput, ReassessmentDecisionInputSchema } from '../reassessment-decision';
import { ReassessmentResumeConsentSchema } from '../reassessment-resume-consent';
import { CurationBatchService } from './curation-batch.service';
import { curationPromptVersion } from './curation-prompt-version';
import { CurationReadBudgetExceeded, reserveCurationRead } from './curation-read-budget';
import { HistoryService } from './history.service';
import { attributeCurrentHistoryProject } from './history-folder-attribution';
import { selectReassessmentEvidence } from './history-reassessment-evidence';
import { memoryRecordIdentity } from './memory-record-identity';
import { reassessmentProviderOperation, reassessmentProviderState } from './reassessment-provider-operation';
import { ScopedMemoryMcpGateway } from './scoped-memory-mcp-gateway.service';

/** Internal metadata preparation only. No payloads or model tools are exposed;
 * execution must reauthorize policy, attribution and each source at read time. */
@Injectable()
export class HistoryReassessmentService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly curationBatch: CurationBatchService,
    private readonly history: HistoryService,
    @Optional() private readonly gateway?: ScopedMemoryMcpGateway,
  ) {}

  /** The old record is a candidate to correct, never independent supporting
   * evidence. Only its server-bound identity can be read; no paths are returned. */
  async readRecord(taskId: string, offset = 0) {
    if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new Error('Invalid record offset');
    if (!this.gateway) throw new Error('Reassessment provider unavailable');
    const initial = await this.authorizeTask(taskId);
    if (initial.batch.reassessmentDecision) throw new Error('Reassessment decision already published');
    const write = await this.db.getRepository(MemoryCurationWriteEntity).findOneByOrFail({ id: initial.authority.reassessment!.writeId });
    const plan = reassessmentProviderOperation(write, {
      outcome: 'remove',
      reason: 'Read identity only',
      reviewedSourceIds: initial.batch.sources.map((source) => source.id),
    });
    if (plan.expected.length > 100_000 || offset > plan.expected.length) throw new Error('Record exceeds reading boundary');
    const scope = initial.authority.target;
    const project = scope.type === 'project' ? await this.history.assertProject(scope.id, initial.authority.principalId) : undefined;
    const authorize = async () => {
      const current = await this.authorizeTask(taskId);
      if (!sameCurationAuthority(current.authority, initial.authority) || current.batch.reassessmentDecision)
        throw new Error('Reassessment record access changed');
      const latest = await this.db.getRepository(MemoryCurationWriteEntity).findOneByOrFail({ id: write.id });
      if (
        latest.backend !== write.backend ||
        latest.operation !== write.operation ||
        latest.scopeId !== write.scopeId ||
        latest.scopeType !== write.scopeType ||
        JSON.stringify(latest.request) !== JSON.stringify(write.request)
      )
        throw new Error('Reassessment record changed');
      if (scope.type === 'project' && (await this.history.assertProject(scope.id, initial.authority.principalId)).localFolderPath !== project?.localFolderPath)
        throw new Error('Reassessment project folder changed');
    };
    return this.gateway.withStoreExclusive({ backend: write.backend, scope }, async () => {
      await authorize();
      const content = plan.expected.slice(offset, offset + 16_000);
      // Charge attempts, including conflicts/timeouts, before touching a provider.
      try {
        await reserveCurationRead(this.db, taskId, content.length, 0, {
          calls: initial.policy.maxReadCalls,
          textCharacters: initial.policy.maxReadTextCharacters,
          imageBytes: initial.policy.maxReadImageBytes,
        });
      } catch (error) {
        if (error instanceof CurationReadBudgetExceeded) {
          await this.db
            .getRepository(CurationBatchEntity)
            .update(
              { id: initial.authority.batchId, state: 'running', leaseToken: initial.authority.leaseToken! },
              { errorCode: 'CURATION_READ_BUDGET_EXHAUSTED' },
            );
        }
        throw error;
      }
      await authorize();
      let result: unknown;
      try {
        result = await this.gateway!.callTool({ backend: write.backend, scope, project, access: ['read'], ...plan.read, beforeCall: authorize });
      } catch {
        throw new Error('Reassessment record requires reconciliation');
      }
      await authorize();
      if (reassessmentProviderState(plan, result) !== 'original') throw new Error('Reassessment record requires reconciliation');
      await authorize();
      return { role: 'candidate-not-evidence' as const, content, nextOffset: offset + content.length < plan.expected.length ? offset + content.length : null };
    });
  }

  /** Persist the agency's proposal before provider work. It is immutable and
   * retry-safe, but never marks the batch or deletion as successfully applied. */
  async publishDecision(taskId: string, value: ReassessmentDecisionInput) {
    const input = ReassessmentDecisionInputSchema.parse(value);
    input.reviewedSourceIds = [...new Set(input.reviewedSourceIds)].sort();
    if (input.outcome === 'replace') input.sourceIds = [...new Set(input.sourceIds)].sort();
    return serializeDataSourceWrite(this.db, async () => {
      const { task, authority, batch } = await this.authorizeTask(taskId);
      const ids = batch.sources.map((source) => source.id).sort();
      if (JSON.stringify(input.reviewedSourceIds) !== JSON.stringify(ids)) throw new Error('Reassessment must account for every remaining source');
      if (input.outcome === 'replace' && input.sourceIds.some((id) => !ids.includes(id))) throw new Error('Reassessment cited evidence outside its batch');
      return runSerializedTransaction(this.db, async (manager) => {
        const repo = manager.getRepository(CurationBatchEntity);
        const current = await repo.findOneByOrFail({ id: batch.id });
        if (
          current.state !== 'running' ||
          current.leaseToken !== authority.leaseToken ||
          !current.leaseUntil ||
          current.leaseUntil <= new Date() ||
          !sameCurationAuthority(current.authority, authority)
        )
          throw new Error('Reassessment lease changed');
        if ((await this.history.principal()) !== authority.principalId) throw new Error('Reassessment account changed');
        if (current.reassessmentDecision) {
          if (JSON.stringify(current.reassessmentDecision.input) !== JSON.stringify(input)) throw new Error('Published reassessment cannot be overwritten');
          return current.reassessmentDecision;
        }
        const decision = {
          input,
          taskId: task.id,
          deletionId: authority.reassessment!.deletionId,
          writeId: authority.reassessment!.writeId,
          agencyVersion: task.agencyVersionId ?? 'seed-v1',
          promptVersion: curationPromptVersion(task.input),
          publishedAt: new Date().toISOString(),
        };
        await repo.update(batch.id, { reassessmentDecision: decision });
        return decision;
      });
    });
  }

  /** Dedicated tools call this before and after access. No target arguments
   * supplied by a model are accepted; all destinations come from the task. */
  async authorizeTask(taskId: string, mode: 'model' | 'application' = 'model') {
    const task = await this.db.getRepository(TaskEntity).findOneBy({ id: taskId });
    if (!task || (task.status !== 'running' && !(mode === 'application' && task.status === 'completed')))
      throw new Error('Reassessment requires a running task or completed application task');
    const authority = CurationAuthoritySchema.parse(task?.triggerExecution?.curation);
    if (!authority.reassessment) throw new Error('Task is not a record reassessment');
    if (authority.principalId !== (await this.history.principal())) throw new Error('Reassessment account changed');
    const batch = await this.db.getRepository(CurationBatchEntity).findOneBy({ id: authority.batchId });
    if (
      !batch ||
      batch.purpose !== 'memory' ||
      batch.state !== 'running' ||
      !authority.leaseToken ||
      authority.leaseToken !== batch.leaseToken ||
      !batch.leaseUntil ||
      batch.leaseUntil <= new Date() ||
      !sameCurationAuthority(authority, batch.authority)
    )
      throw new Error('Reassessment lease is not authorized');
    const projectId = authority.target.type === 'project' ? authority.target.id : undefined;
    const setting = await this.history.setting(projectId);
    const personal = projectId ? await this.history.setting() : setting;
    if (
      setting.principalId !== authority.principalId ||
      personal.principalId !== authority.principalId ||
      setting.version !== authority.policyVersion ||
      personal.version !== authority.capturePolicyVersion ||
      personal.deviceId !== authority.deviceId
    )
      throw new Error('Reassessment policy changed');
    const prepared = await this.prepare(authority.reassessment.deletionId, authority.reassessment.writeId);
    if (
      prepared.principalId !== authority.principalId ||
      prepared.target.type !== authority.target.type ||
      prepared.target.id !== authority.target.id ||
      JSON.stringify(prepared.sourceIds) !== JSON.stringify(batch.sources.map((source) => source.id).sort())
    )
      throw new Error('Reassessment provenance changed');
    for (const reference of batch.sources) {
      const source = await this.db.getRepository(HistorySourceEntity).findOneBy({ id: reference.id, principalId: authority.principalId, state: 'available' });
      if (!source || source.hash !== reference.hash || source.kind !== reference.kind || (projectId && source.projectId !== projectId))
        throw new Error('Reassessment source changed');
      if (source.kind === 'computer-history' && (!personal.policy.enabled || source.deviceId !== personal.deviceId))
        throw new Error('Reassessment capture authorization changed');
      if (source.kind === 'computer-history' && projectId) {
        const evidence = await this.history.readSource(source.id);
        if (
          !evidence.content ||
          (await attributeCurrentHistoryProject(evidence.content, personal.rules, (id) => this.history.assertProject(id, authority.principalId))).projectId !==
            projectId
        )
          throw new Error('Reassessment project attribution changed');
      }
    }
    if ((await this.history.principal()) !== authority.principalId) throw new Error('Reassessment account changed');
    return { task: task!, authority, batch, policy: HistoryPolicySchema.parse(setting.policy) };
  }

  async prepare(deletionId: string, writeId: string): Promise<{ sourceIds: string[]; principalId: string; target: { type: 'user' | 'project'; id: string } }> {
    const principalId = await this.history.principal();
    return runSerializedTransaction(this.db, (manager) => this.prepareSnapshot(manager, deletionId, writeId, principalId));
  }

  /** Explicit staging/retry. Retain the original decision and unknown provider
   * intent: the dedicated application step reads the provider before any retry. */
  async enqueue(deletionId: string, writeId: string, options: { resumeInterrupted?: boolean; authorizeScheduledResume?: boolean } = {}) {
    const prepared = await this.prepare(deletionId, writeId);
    const projectId = prepared.target.type === 'project' ? prepared.target.id : undefined;
    const project = projectId ? await this.history.assertProject(projectId, prepared.principalId) : undefined;
    const setting = await this.history.setting(projectId);
    const personal = projectId ? await this.history.setting() : setting;
    if (setting.principalId !== prepared.principalId || personal.principalId !== prepared.principalId) throw new Error('Reassessment account changed');
    const references: HistorySourceReference[] = [];
    for (const id of prepared.sourceIds) {
      if ((await this.history.principal()) !== prepared.principalId) throw new Error('Reassessment account changed');
      for (const expected of [setting, personal]) {
        const actual = await this.db.getRepository(HistorySettingEntity).findOneBy({ id: expected.id, principalId: prepared.principalId });
        if (!actual || actual.version !== expected.version) throw new Error('Reassessment policy changed');
      }
      if (projectId && (await this.history.assertProject(projectId, prepared.principalId)).localFolderPath !== project?.localFolderPath)
        throw new Error('Reassessment project folder changed');
      const metadata = await this.db.getRepository(HistorySourceEntity).findOneBy({ id, principalId: prepared.principalId, state: 'available' });
      if (!metadata) throw new Error('Reassessment source is unavailable');
      if (metadata.kind === 'computer-history' && !personal.policy.enabled) throw new Error('Computer History processing is disabled');
      if (metadata.kind === 'computer-history' && metadata.deviceId !== personal.deviceId) throw new Error('Reassessment capture device changed');
      const result = await this.history.readSource(id);
      if (result.source.state !== 'available' || result.source.hash !== metadata.hash || result.source.kind !== metadata.kind)
        throw new Error('Reassessment source changed');
      if (
        metadata.kind === 'computer-history' &&
        projectId &&
        (!result.content ||
          (await attributeCurrentHistoryProject(result.content, personal.rules, (id) => this.history.assertProject(id, prepared.principalId))).projectId !==
            projectId)
      )
        throw new Error('Project attribution revoked');
      references.push({ id, kind: metadata.kind, hash: metadata.hash, observedAt: metadata.observedAt.toISOString(), localDate: metadata.localDate });
    }
    return runSerializedTransaction(this.db, async (manager) => {
      const current = await this.prepareSnapshot(manager, deletionId, writeId, prepared.principalId);
      if (JSON.stringify(current) !== JSON.stringify(prepared)) throw new Error('Reassessment provenance changed');
      if (projectId && (await this.history.assertProject(projectId, prepared.principalId)).localFolderPath !== project?.localFolderPath)
        throw new Error('Reassessment project folder changed');
      for (const expected of [setting, personal]) {
        const actual = await manager.getRepository(HistorySettingEntity).findOneBy({ id: expected.id, principalId: prepared.principalId });
        if (!actual || actual.version !== expected.version) throw new Error('Reassessment policy changed');
      }
      for (const reference of references) {
        const source = await manager.getRepository(HistorySourceEntity).findOneBy({ id: reference.id, principalId: prepared.principalId, state: 'available' });
        if (
          !source ||
          source.hash !== reference.hash ||
          source.kind !== reference.kind ||
          (projectId && source.projectId !== projectId) ||
          (source.kind === 'computer-history' && source.deviceId !== personal.deviceId)
        )
          throw new Error('Reassessment source changed');
      }
      const batch = await this.curationBatch.enqueue(
        {
          purpose: 'memory',
          sources: references,
          authority: {
            principalId: prepared.principalId,
            target: { type: projectId ? MemoryStoreScopeType.PROJECT : MemoryStoreScopeType.USER, id: prepared.target.id },
            policyVersion: setting.version,
            capturePolicyVersion: personal.version,
            deviceId: personal.deviceId,
            reassessment: { deletionId, writeId },
          },
        },
        manager,
      );
      if (
        batch.authority.policyVersion !== setting.version ||
        batch.authority.capturePolicyVersion !== personal.version ||
        batch.authority.deviceId !== personal.deviceId
      )
        throw new Error('Existing reassessment requires policy reconciliation');
      const deletions = manager.getRepository(HistoryDeletionEntity);
      const deletion = await deletions.findOneByOrFail({ id: deletionId, principalId: prepared.principalId });
      const operation = deletion.providerOperations.find((item) => item.writeId === writeId)!;
      if (operation.reassessmentBatchId && operation.reassessmentBatchId !== batch.id)
        throw new Error('Existing reassessment must be reconciled before staging another batch');
      if (options.resumeInterrupted && batch.state === 'running' && batch.leaseUntil && batch.leaseUntil <= new Date()) {
        batch.state = 'unknown';
        batch.leaseToken = null;
        batch.leaseUntil = null;
      }
      if (options.resumeInterrupted && ['unknown', 'partial', 'failed'].includes(batch.state)) {
        if (batch.leaseToken || batch.leaseUntil || batch.reassessmentApplication?.finalizedAt)
          throw new Error('Reassessment still requires lease reconciliation');
        // Do not rewrite the old task's immutable envelope or the decision. A
        // fresh claim gets a new lease; stale executors remain unauthorized.
        batch.state = 'pending';
        batch.errorCode = null;
        await manager.getRepository(CurationBatchEntity).save(batch);
      }
      operation.reassessmentBatchId = batch.id;
      if (options.authorizeScheduledResume === true && batch.state === 'pending') {
        batch.reassessmentResumeConsent = ReassessmentResumeConsentSchema.parse({
          version: 1,
          principalId: prepared.principalId,
          batchId: batch.id,
          batchKey: batch.batchKey,
          policyVersion: setting.version,
          capturePolicyVersion: personal.version,
          authorizedAt: new Date().toISOString(),
        });
        await manager.getRepository(CurationBatchEntity).save(batch);
      }
      await deletions.save(deletion);
      return batch;
    });
  }

  private async prepareSnapshot(
    manager: EntityManager,
    deletionId: string,
    writeId: string,
    principalId: string,
  ): Promise<{ sourceIds: string[]; principalId: string; target: { type: 'user' | 'project'; id: string } }> {
    const deletion = await manager.getRepository(HistoryDeletionEntity).findOneBy({ id: deletionId, principalId });
    const operation = deletion?.providerOperations.find((item) => item.writeId === writeId);
    if (!operation) throw new Error('Reassessment operation not found');
    if (operation.scopeType !== 'user' && operation.scopeType !== 'project') throw new Error('Unsupported reassessment scope');
    if (operation.scopeType === 'project') await this.history.assertProject(operation.scopeId, principalId);
    else if (operation.scopeId !== principalId) throw new Error('Reassessment principal mismatch');
    // Bound memory use, but never silently truncate the contribution set.
    const writes = await manager.getRepository(MemoryCurationWriteEntity).find({
      where: {
        backend: operation.backend,
        scopeType: operation.scopeType === 'user' ? MemoryStoreScopeType.USER : MemoryStoreScopeType.PROJECT,
        scopeId: operation.scopeId,
        supersededByBatchId: IsNull(),
      },
      order: { id: 'ASC' },
      take: 10_001,
    });
    if (writes.length > 10_000) throw new Error('Reassessment store requires paginated reconciliation');
    const target = writes.find((write) => write.id === writeId);
    const identity = target && memoryRecordIdentity(target);
    if (!identity) throw new Error('Reassessment record identity is unknown');
    const ids = [...new Set(writes.filter((write) => memoryRecordIdentity(write) === identity).flatMap((write) => write.sourceIds ?? []))];
    if (ids.length > 1000) throw new Error('Reassessment provenance exceeds source budget');
    const sources: HistorySourceEntity[] = [];
    for (let offset = 0; offset < ids.length; offset += 200) {
      sources.push(...(await manager.getRepository(HistorySourceEntity).findBy({ id: In(ids.slice(offset, offset + 200)), principalId })));
    }
    const deletedSourceIds = new Set([...deletion!.sourceIds, ...sources.filter((source) => source.state === 'deleted').map((source) => source.id)]);
    const sourceIds = selectReassessmentEvidence({ principalId, operation, writes, sources, deletedSourceIds });
    if ((await this.history.principal()) !== principalId) throw new Error('Reassessment account changed');
    if (operation.scopeType === 'project') await this.history.assertProject(operation.scopeId, principalId);
    return { sourceIds, principalId, target: { type: operation.scopeType, id: operation.scopeId } };
  }
}
