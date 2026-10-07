import { createHash } from 'node:crypto';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineAccessService } from '@/server/lilka/memories/domain/services/memory-engine-access.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { LearningSignal } from '../learning-signal.types';
import { MEMORY_ENGINE_FIXTURE_VERSION } from './memory-engine-evaluation-fixtures';
import { MemoryEngineEvolutionService } from './memory-engine-evolution.service';

const SuggestionSchema = z
  .object({ action: z.literal('revise-engine'), document: MemoryEngineDocumentSchema, expectedBindingRevision: z.number().int().positive() })
  .strict();
export type PreparedLearningRoute = { targetId: string; proposedChange: Record<string, unknown>; metadata: Record<string, unknown> };

/** Post-extraction Improvements executor. Model output requests a draft; only
 * server evaluation IDs can make its later activation proposal actionable. */
@Injectable()
export class LearningEngineSuggestionService implements OnModuleDestroy {
  private readonly shutdown = new AbortController();
  onModuleDestroy() {
    this.shutdown.abort(new Error('LEARNING_ENGINE_EXECUTOR_SHUTDOWN'));
  }
  private readonly active = new Map<string, string>();
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly access: MemoryEngineAccessService,
    private readonly engines: MemoryEngineStoreService,
    private readonly evolution: MemoryEngineEvolutionService,
  ) {}
  private async initialize() {
    await this.db.query(
      'CREATE TABLE IF NOT EXISTS learning_engine_suggestions (id TEXT PRIMARY KEY, digest TEXT NOT NULL, state TEXT NOT NULL, payload TEXT NOT NULL)',
    );
  }
  private async context(signal: LearningSignal) {
    const input = await this.access.resolve(
      {
        scopeType: signal.scope.type as MemoryStoreScopeType,
        ...(signal.scope.type === 'project' ? { projectId: signal.scope.id } : {}),
        expectedPrincipal: signal.principalId,
      },
      'suggest',
    );
    const [row] = await this.db.query('SELECT payload FROM learning_signals WHERE id=?', [signal.id]);
    if (!row || !['pending', 'failed'].includes(JSON.parse(row.payload).state)) throw new Error('LEARNING_ENGINE_SIGNAL_CHANGED');
    for (const [id, hash] of Object.entries(signal.sourceHashes)) {
      const source = await this.db.getRepository(HistorySourceEntity).findOneBy({ id, principalId: signal.principalId, state: 'available' });
      if (!source || source.hash !== hash || (signal.scope.type === 'project' && source.projectId !== signal.scope.id))
        throw new Error('LEARNING_SOURCE_REVOKED');
    }
    const sourceRun = await this.engines.readRun(input, signal.runId);
    if (!sourceRun || sourceRun.state !== 'completed') throw new Error('LEARNING_ENGINE_EXTRACTION_NOT_COMPLETED');
    this.shutdown.signal.throwIfAborted();
    if (!(await this.engines.read(input)).binding.configuration.enabled) throw new Error('LEARNING_ENGINE_DISABLED');
    return input;
  }
  async prepare(signal: LearningSignal, index: number): Promise<PreparedLearningRoute> {
    await this.initialize();
    const route = signal.input.routes[index];
    const request = SuggestionSchema.parse(route.proposedChange);
    const key = `${signal.principalId}:${signal.scope.type}:${signal.scope.id}`;
    const jobId = `learning:${signal.id}:${index}`;
    if (this.active.has(key)) throw new Error('LEARNING_ENGINE_EVALUATION_BUSY');
    this.active.set(key, jobId);
    try {
      const digest = createHash('sha256')
        .update(JSON.stringify({ signal: signal.fingerprint, request }))
        .digest('hex');
      let input = await this.context(signal);
      const effective = await this.engines.read(input);
      if (request.expectedBindingRevision !== signal.engineRevision || effective.binding.revision !== request.expectedBindingRevision)
        throw new Error('LEARNING_ENGINE_BASE_CHANGED');
      if (route.targetId && route.targetId !== effective.definition.id) throw new Error('LEARNING_ENGINE_TARGET_CHANGED');
      const [job] = await this.db.query('SELECT * FROM learning_engine_suggestions WHERE id=?', [jobId]);
      if (job) {
        if (job.digest !== digest) throw new Error('LEARNING_ENGINE_REQUEST_CHANGED');
        if (job.state === 'completed') return JSON.parse(job.payload).result;
        if (job.state === 'running') {
          const payload = JSON.parse(job.payload);
          await this.db.query('UPDATE learning_engine_suggestions SET state=?,payload=? WHERE id=?', [
            'failed',
            JSON.stringify({
              ...payload,
              finishedAt: new Date().toISOString(),
              durationMs: Math.max(0, Date.now() - Date.parse(payload.startedAt)),
              errorCode: 'LEARNING_ENGINE_EVALUATION_INTERRUPTED',
            }),
            jobId,
          ]);
          throw new Error('LEARNING_ENGINE_EVALUATION_INTERRUPTED');
        }
        throw new Error('LEARNING_ENGINE_EVALUATION_FAILED');
      }
      const draft = await this.engines.createDraft(input, {
        document: request.document,
        requestKey: jobId,
        authorize: async () => {
          await this.context(signal);
          if ((await this.engines.read(input)).binding.revision !== request.expectedBindingRevision) throw new Error('LEARNING_ENGINE_BASE_CHANGED');
        },
      });
      await runSerializedTransaction(this.db, async (manager) => {
        await manager.query('INSERT INTO learning_engine_suggestions VALUES (?,?,?,?)', [
          jobId,
          digest,
          'running',
          JSON.stringify({ draftId: draft.id, startedAt: new Date().toISOString() }),
        ]);
      });
      // No SQLite coordinator slot is held across paid model calls. The existing
      // evaluator keeps its 120s budget per engine; this whole comparison is 250s.
      const abort = AbortSignal.any([this.shutdown.signal, AbortSignal.timeout(250_000)]);
      const startedAt = new Date().toISOString();
      const started = Date.now();
      try {
        const evaluation = await this.evolution.evaluate(input, draft.id, { signal: abort });
        abort.throwIfAborted();
        input = await this.context(signal);
        const current = await this.engines.readDraft(input, draft.id);
        if (
          !evaluation.passed ||
          evaluation.fixtureVersion !== MEMORY_ENGINE_FIXTURE_VERSION ||
          !current ||
          evaluation.draftDigest !== current.digest ||
          evaluation.draftRevision !== current.revision
        )
          throw new Error('LEARNING_ENGINE_EVALUATION_FAILED');
        if ((await this.engines.read(input)).binding.revision !== request.expectedBindingRevision) throw new Error('LEARNING_ENGINE_BASE_CHANGED');
        const result: PreparedLearningRoute = {
          targetId: draft.engineId,
          proposedChange: {
            draftId: draft.id,
            draftRevision: current.revision,
            evaluationId: evaluation.id,
            expectedBindingRevision: draft.baseBindingRevision,
            baseRevisionId: draft.baseRevisionId,
          },
          metadata: {
            engineOwner: signal.scope,
            evaluationId: evaluation.id,
            fixtureVersion: evaluation.fixtureVersion,
            evaluation: {
              passed: evaluation.passed,
              report: evaluation.report,
              draftDigest: evaluation.draftDigest,
              draftRevision: evaluation.draftRevision,
              fixtureVersion: evaluation.fixtureVersion,
            },
          },
        };
        await this.db.query('UPDATE learning_engine_suggestions SET state=?,payload=? WHERE id=?', [
          'completed',
          JSON.stringify({ draftId: draft.id, result, startedAt, finishedAt: new Date().toISOString(), durationMs: Date.now() - started }),
          jobId,
        ]);
        return result;
      } catch (error) {
        await this.db.query('UPDATE learning_engine_suggestions SET state=?,payload=? WHERE id=?', [
          'failed',
          JSON.stringify({
            draftId: draft.id,
            startedAt,
            finishedAt: new Date().toISOString(),
            durationMs: Date.now() - started,
            errorCode: 'LEARNING_ENGINE_EVALUATION_FAILED',
          }),
          jobId,
        ]);
        throw error;
      }
    } finally {
      this.active.delete(key);
    }
  }
  async resetFailed(signalId: string) {
    await this.initialize();
    if ([...this.active.values()].some((jobId) => jobId.startsWith(`learning:${signalId}:`))) throw new Error('LEARNING_ENGINE_EVALUATION_BUSY');
    await this.db.query("DELETE FROM learning_engine_suggestions WHERE id LIKE ? AND state IN ('failed','running')", [`learning:${signalId}:%`]);
  }
}
