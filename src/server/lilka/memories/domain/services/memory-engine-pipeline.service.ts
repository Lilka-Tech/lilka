import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import type { MemoryCandidate } from '../memory-candidate.types';
import { MemoryBackendKind, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import { MemoryCandidateService } from './memory-candidate.service';
import { evaluateCandidateDecision } from './memory-candidate-policy';
import { MemoryDomainService } from './memory-domain.service';
import { MemoryEngineStoreService } from './memory-engine-store.service';
import { MemorySkillPromotionService } from './memory-skill-promotion.service';
import { NativeMemoryStoreService, nativeMemoryScope } from './native-memory-store.service';
import { ScopedMemoryMcpGateway } from './scoped-memory-mcp-gateway.service';

@Injectable()
export class MemoryEnginePipelineService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly candidates: MemoryCandidateService,
    private readonly engines: MemoryEngineStoreService,
    private readonly domains: MemoryDomainService,
    private readonly store: NativeMemoryStoreService,
    private readonly gateway: ScopedMemoryMcpGateway,
    private readonly promotions: MemorySkillPromotionService,
  ) {}
  /** Invoked after extraction or explicitly by maintenance; no hidden timer.
   * Candidates are the durable queue. Request keys + atomic publication allow
   * restart after any checkpoint without replaying an accepted effect. */
  async drain(input: ResolveMemoryStoreInput, runId?: string) {
    const { records } = await this.candidates.list(input, { state: 'pending', limit: 100, runId });
    let consolidated = 0,
      discarded = 0,
      pending = 0;
    for (const candidate of records.filter((record) => !runId || record.runId === runId)) {
      if (!candidate.input || (candidate.result?.nextRetryAt && Date.parse(candidate.result.nextRetryAt) > Date.now())) continue;
      try {
        const result = await this.gateway.withStoreExclusive(input, () => this.apply(input, candidate));
        if (result === 'consolidated') consolidated++;
        else if (result === 'discarded') discarded++;
        else pending++;
      } catch (error) {
        const current = await this.candidates.get(input, candidate.id);
        if (current?.state === 'pending') {
          const message = error instanceof Error ? error.message : '';
          const semantic =
            /Observed memory changed|Memory already exists|Related memory|body must contain|Evidence revoked|evidence revoked|source batch revoked|Candidate account changed|Existing claims|unowned|Skill package changed/.test(
              message,
            ) ||
            (typeof error === 'object' && error !== null && 'status' in error && error.status === 409);
          await this.candidates.transition(input, current.id, current.revision, semantic ? 'awaiting-resolution' : 'pending', {
            reason: semantic ? 'effect-conflict-or-revoked-evidence' : 'retryable-runtime-failure',
            nextRetryAt: semantic ? undefined : new Date(Date.now() + 5000).toISOString(),
          });
        }
        pending++;
      }
    }
    return { consolidated, discarded, pending };
  }
  private async apply(input: ResolveMemoryStoreInput, pendingCandidate: MemoryCandidate) {
    let candidate = pendingCandidate;
    if (candidate.scope !== nativeMemoryScope(input)) throw new Error('Candidate scope mismatch');
    const run = await this.engines.readRun(input, candidate.runId);
    if (!run || run.principalId !== candidate.principalId || !run.snapshot.configuration.enabled) throw new Error('Candidate engine run unavailable');
    if (!run.snapshot.document.stages.some((stage) => stage.kind === 'consolidation')) {
      await this.candidates.transition(input, candidate.id, candidate.revision, 'awaiting-resolution', { reason: 'consolidation-stage-not-configured' });
      return 'awaiting-resolution';
    }
    candidate = await this.candidates.accumulateProcedure(input, candidate);
    const value = candidate.input!;
    await this.candidates.assertSources(this.db.manager, candidate);
    await this.domains.assertLinks(input, value.domainId, [
      ...new Set([...value.skillIds, ...(value.operation.type === 'propose-improvement' ? [value.operation.skillId] : [])]),
    ]);
    const decision = evaluateCandidateDecision(run.snapshot.document, {
      ...value,
      scope: input.scope.type,
      authorizedSourceIds: candidate.sourceIds,
      sourceCount: new Set(candidate.sourceReferences.map((ref) => ref.episodeKey)).size,
      authorizedSkillIds: [...value.skillIds, ...(value.operation.type === 'propose-improvement' ? [value.operation.skillId] : [])],
    });
    if (decision.decision === 'discard' || decision.decision === 'awaiting-resolution') {
      const state = decision.decision === 'discard' ? 'discarded' : 'awaiting-resolution';
      await this.candidates.transition(input, candidate.id, candidate.revision, state, { reason: decision.reason });
      return state;
    }
    if (decision.decision === 'propose-improvement') {
      if (new Set(candidate.sourceReferences.map((ref) => ref.episodeKey)).size < 2) {
        await this.candidates.transition(input, candidate.id, candidate.revision, 'awaiting-resolution', { reason: 'procedure-needs-independent-episodes' });
        return 'awaiting-resolution';
      }
      const proposal = await this.promotions.propose(input, candidate);
      const current = await this.candidates.get(input, candidate.id);
      if (current?.state === 'consolidated') return 'consolidated';
      if (current?.state === 'pending')
        await this.candidates.transition(input, current.id, current.revision, 'awaiting-resolution', {
          proposalId: proposal.id,
          reason: 'proposal-awaiting-existing-approval',
        });
      return 'awaiting-resolution';
    }
    const operation = value.operation;
    if (operation.type === 'discard' || operation.type === 'propose-improvement') throw new Error('Invalid candidate operation');
    const records = await this.store.all(input);
    const current =
      operation.type === 'create'
        ? await this.store.read(input, operation.path)
        : records.find((record) => record.id === operation.recordId && !record.deleted);
    if (operation.type !== 'create' && (!current || current.revision !== operation.expectedRevision)) throw new Error('Observed memory changed');
    if (operation.type === 'create' && current) throw new Error('Memory already exists; explicit update needed');
    if (operation.type === 'relate' && operation.relatedRecordIds.some((id) => !records.some((record) => record.id === id && !record.deleted)))
      throw new Error('Related memory is not current in this scope');
    let body = operation.type === 'relate' ? current!.body : operation.body;
    if (operation.type !== 'relate') {
      const supported = value.claims.map((claim) => claim.text).join('\n\n');
      if (body !== supported) throw new Error('Page body must contain exactly the supported claims');
    }
    const task = await this.db.getRepository(TaskEntity).findOneBy({ id: candidate.taskId });
    if (!task?.triggerExecution) throw new Error('Candidate task provenance unavailable');
    const path = operation.type === 'create' ? operation.path : current!.path;
    const merging = operation.type === 'update' && value.kind !== 'correction';
    if (
      merging &&
      (!current?.metadata ||
        current.metadata.validity !== 'current' ||
        current.metadata.claims.some((claim) => claim.basis === 'hypothesis' || !claim.sourceIds.length))
    )
      throw new Error('Existing claims require review before aggregation');
    const oldClaims = merging || operation.type === 'relate' ? (current!.metadata?.claims ?? []) : [];
    const claims = [...new Map([...oldClaims, ...(operation.type === 'relate' ? [] : value.claims)].map((claim) => [claim.text, claim])).values()];
    if (merging) body = claims.map((claim) => claim.text).join('\n\n');
    const sourceIds = [...new Set(claims.flatMap((claim) => claim.sourceIds))];
    const metadata =
      operation.type === 'relate'
        ? { ...current!.metadata!, relatedRecordIds: operation.relatedRecordIds }
        : { kind: value.kind, validity: 'current' as const, claims, domainId: value.domainId, skillIds: value.skillIds, verifiedAt: new Date().toISOString() };
    const auditId = randomUUID(),
      operationKey = createHash('sha256').update(`candidate:${candidate.id}`).digest('hex');
    await this.store.write(input, {
      path,
      body,
      title: claims[0]?.text.slice(0, 300) ?? '',
      sourceIds,
      taskId: candidate.taskId,
      expectedRevision: current?.revision ?? 0,
      requestKey: `candidate:${candidate.id}`,
      metadata,
      authorize: async (manager) => {
        await this.candidates.assertSources(manager, candidate);
        for (const sourceId of oldClaims.flatMap((claim) => claim.sourceIds)) {
          const source = await manager.getRepository(HistorySourceEntity).findOneBy({ id: sourceId });
          if (
            !source ||
            source.state !== 'available' ||
            (input.scope.type === 'project' ? source.projectId !== input.scope.id : source.principalId !== candidate.principalId)
          )
            throw new Error('Preserved claim evidence revoked');
        }
      },
      publish: async (manager, record) => {
        const repo = manager.getRepository(MemoryCurationWriteEntity);
        const prior = await repo.findOneBy({ operationKey });
        if (!prior)
          await repo.save(
            repo.create({
              id: auditId,
              taskId: candidate.taskId,
              triggerExecutionId: task.triggerExecution!.id,
              batchId: candidate.batchId,
              backend: MemoryBackendKind.OPERATIONAL,
              scopeType: input.scope.type,
              scopeId: input.scope.id,
              operation: 'memory_write_page',
              operationKey,
              requestHash: operationKey,
              request: { path, body, expectedRevision: current?.revision ?? 0 },
              sourceIds,
              status: 'completed',
              result: { native: true, ...record },
            }),
          );
        const latest = await this.candidates.get(input, candidate.id);
        if (!latest || latest.state !== 'pending' || latest.revision !== candidate.revision) throw new Error('Candidate publication changed');
        const next = {
          ...latest,
          state: 'consolidated',
          revision: latest.revision + 1,
          result: { recordId: record.id, revision: record.revision },
          updatedAt: new Date().toISOString(),
        };
        await manager.query('UPDATE memory_candidates SET state=?,revision=?,payload=? WHERE id=? AND revision=?', [
          'consolidated',
          next.revision,
          JSON.stringify(next),
          candidate.id,
          candidate.revision,
        ]);
      },
    });
    return 'consolidated';
  }
}
