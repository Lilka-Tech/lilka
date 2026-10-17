import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, type EntityManager } from 'typeorm';
import { ImprovementProposalEntity } from '@/server/lilka/improvements/domain/entities/improvement-proposal.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { ImprovementProposalStatus } from '@/server/shared/enums/improvements/improvement-proposal-status.enum';
import { assertSafeLearningPayload } from '@/server/shared/helpers/learning-payload-safety.helper';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import { HistorySourceEntity } from '../entities/history-source.entity';
import { type MemoryCandidate, MemoryCandidateInputSchema, type MemoryCandidateState } from '../memory-candidate.types';
import type { ResolveMemoryStoreInput } from '../memory-runtime.types';
import { CurationSourceAccessService } from './curation-source-access.service';
import { MemoryDomainService } from './memory-domain.service';
import { MemoryEngineStoreService } from './memory-engine-store.service';
import { nativeMemoryPath, nativeMemoryScope } from './native-memory-store.service';
import { resolvePrivateMemoryPrincipal } from './private-memory-principal';
import { assertProvenanceSourceSnapshot } from './provenance-source-snapshot';

@Injectable()
export class MemoryCandidateService {
  private initialized?: Promise<void>;
  constructor(
    @InjectDataSource() readonly db: DataSource,
    private readonly sources: CurationSourceAccessService,
    private readonly domains: MemoryDomainService,
    private readonly engines: MemoryEngineStoreService,
  ) {}
  initialize() {
    this.initialized ??= runSerializedTransaction(this.db, async (manager) => {
      await manager.query(
        'CREATE TABLE IF NOT EXISTS memory_candidates (id TEXT PRIMARY KEY, scope TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL, dedupe_key TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE(scope,dedupe_key))',
      );
      await manager.query('CREATE TABLE IF NOT EXISTS memory_candidate_extractions (batch_id TEXT PRIMARY KEY, run_id TEXT NOT NULL, payload TEXT NOT NULL)');
    });
    return this.initialized;
  }
  async list(
    input: ResolveMemoryStoreInput,
    options: { state?: MemoryCandidateState; runId?: string; offset?: number; limit?: number } = {},
  ): Promise<{ records: MemoryCandidate[]; total: number }> {
    await this.initialize();
    const scope = nativeMemoryScope(input),
      offset = Math.max(0, options.offset ?? 0),
      limit = Math.min(100, Math.max(1, options.limit ?? 30));
    const clauses = ['scope=?'],
      params: string[] = [scope];
    if (options.state) {
      clauses.push('state=?');
      params.push(options.state);
    }
    if (options.runId) {
      clauses.push("json_extract(payload,'$.runId')=?");
      params.push(options.runId);
    }
    const where = clauses.join(' AND ');
    const rows = await this.db.query(`SELECT payload FROM memory_candidates WHERE ${where} ORDER BY id LIMIT ? OFFSET ?`, [...params, limit, offset]);
    const [count] = await this.db.query(`SELECT COUNT(*) AS count FROM memory_candidates WHERE ${where}`, params);
    return { records: rows.map((row: { payload: string }) => JSON.parse(row.payload) as MemoryCandidate), total: Number(count.count) };
  }
  /** Bounded execution page; delayed retries and other principals cannot occupy it.
   * Failed attempts update updatedAt, rotating them behind untouched work even
   * when the next worker tick occurs after their retry cooldown expired. */
  async eligible(input: ResolveMemoryStoreInput, runId?: string): Promise<MemoryCandidate[]> {
    await this.initialize();
    const settings = await this.db.getRepository(UserSettingsEntity).findOne({ where: {} });
    if (!settings) return [];
    const principal = resolvePrivateMemoryPrincipal(settings);
    if (input.scope.type === 'user' && input.scope.id !== principal) return [];
    const rows = await this.db.query(
      `SELECT payload FROM memory_candidates WHERE scope=? AND state='pending'
       AND json_extract(payload,'$.principalId')=? AND json_type(payload,'$.input')='object'
       AND (json_extract(payload,'$.result.nextRetryAt') IS NULL OR julianday(json_extract(payload,'$.result.nextRetryAt'))<=julianday(?))
       ${runId ? "AND json_extract(payload,'$.runId')=?" : ''}
       ORDER BY COALESCE(json_extract(payload,'$.updatedAt'),'') ASC, id LIMIT 100`,
      [nativeMemoryScope(input), principal, new Date().toISOString(), ...(runId ? [runId] : [])],
    );
    return rows.map((row: { payload: string }) => JSON.parse(row.payload));
  }
  async get(input: ResolveMemoryStoreInput, id: string): Promise<MemoryCandidate | null> {
    await this.initialize();
    const [row] = await this.db.query('SELECT payload FROM memory_candidates WHERE scope=? AND id=?', [nativeMemoryScope(input), id]);
    return row ? JSON.parse(row.payload) : null;
  }
  async publish(taskId: string, submitted: unknown[]) {
    assertSafeLearningPayload(submitted);
    await this.initialize();
    const { authority, batch } = await this.sources.authorize(taskId);
    if (batch.purpose !== 'memory' || !authority.engineRunId) throw new Error('Candidates require a frozen memory engine run');
    const engineRunId = authority.engineRunId;
    const targetInput = {
      backend: 'operational' as ResolveMemoryStoreInput['backend'],
      scope: authority.target,
      ...(authority.target.type === 'project' ? { project: { id: authority.target.id } } : {}),
    };
    const run = await this.engines.readRun(targetInput, engineRunId);
    if (!run || run.principalId !== authority.principalId || !run.snapshot.configuration.enabled) throw new Error('Frozen engine run is unavailable');
    const stage = run.snapshot.document.stages.find((stage) => stage.kind === 'extraction');
    if (!stage) throw new Error('Engine extraction disabled');
    const maxCandidates = Math.min(100, run.snapshot.configuration.maxCandidates, stage.options.maxCandidates ?? 100);
    if (
      submitted.length > maxCandidates ||
      Buffer.byteLength(JSON.stringify(submitted), 'utf8') > Math.min(run.snapshot.configuration.maxCharacters, stage.options.maxCharacters ?? 100000)
    )
      throw new Error('Too many memory candidates');
    const values = submitted.map((value) => MemoryCandidateInputSchema.parse(value));
    const input: ResolveMemoryStoreInput = {
      backend: 'operational' as ResolveMemoryStoreInput['backend'],
      scope: authority.target,
      ...(authority.target.type === 'project' ? { project: { id: authority.target.id } } : {}),
    };
    for (const value of values) {
      if (value.operation.type === 'create') nativeMemoryPath(value.operation.path);
      await this.domains.assertLinks(input, value.domainId, [
        ...new Set([...value.skillIds, ...(value.operation.type === 'propose-improvement' ? [value.operation.skillId] : [])]),
      ]);
    }
    return runSerializedTransaction(this.db, async (manager) => {
      const records: MemoryCandidate[] = [];
      for (const value of values) {
        const sourceIds = [...new Set(value.claims.flatMap((claim) => claim.sourceIds))].sort();
        await assertProvenanceSourceSnapshot(manager, authority, sourceIds);
        const dedupeKey = createHash('sha256')
          .update(JSON.stringify({ input: value, sources: sourceIds, runId: engineRunId }))
          .digest('hex');
        const scope = nativeMemoryScope(input);
        const [row] = await manager.query('SELECT payload FROM memory_candidates WHERE scope=? AND dedupe_key=?', [scope, dedupeKey]);
        if (row) {
          records.push(JSON.parse(row.payload));
          continue;
        }
        const now = new Date().toISOString();
        const record: MemoryCandidate = {
          id: randomUUID(),
          taskId,
          scope,
          runId: engineRunId,
          batchId: batch.id,
          principalId: authority.principalId,
          sourceReferences: sourceIds.map((sourceId) => ({ sourceId, batchId: batch.id, episodeKey: run.originRunId ?? `batch:${batch.id}` })),
          sourceIds,
          state: 'pending',
          revision: 1,
          dedupeKey,
          input: value,
          result: null,
          createdAt: now,
          updatedAt: now,
        };
        await manager.query('INSERT INTO memory_candidates VALUES (?,?,?,?,?,?)', [
          record.id,
          scope,
          record.state,
          record.revision,
          dedupeKey,
          JSON.stringify(record),
        ]);
        records.push(record);
      }
      await this.sources.authorize(taskId);
      const completion = {
        sourceIds: batch.sources.map((source) => source.id),
        candidateIds: records.map((record) => record.id),
        completedAt: new Date().toISOString(),
      };
      const [old] = await manager.query('SELECT payload FROM memory_candidate_extractions WHERE batch_id=?', [batch.id]);
      if (old && JSON.stringify(JSON.parse(old.payload).candidateIds) !== JSON.stringify(completion.candidateIds))
        throw new Error('Extraction already published; do not change its decision');
      await manager.query('INSERT OR IGNORE INTO memory_candidate_extractions VALUES (?,?,?)', [batch.id, authority.engineRunId, JSON.stringify(completion)]);
      return { candidates: records.map((record) => ({ id: record.id, state: record.state })), empty: !records.length };
    });
  }
  async accumulateProcedure(input: ResolveMemoryStoreInput, candidate: MemoryCandidate): Promise<MemoryCandidate> {
    if (candidate.input?.operation.type !== 'propose-improvement') return candidate;
    const operation = candidate.input.operation;
    const rows = await this.db.query(
      "SELECT payload FROM memory_candidates WHERE scope=? AND state!='discarded' AND json_extract(payload,'$.principalId')=? AND json_extract(payload,'$.input.operation.type')='propose-improvement' AND json_extract(payload,'$.input.operation.skillId')=? AND json_extract(payload,'$.input.operation.content')=? ORDER BY id LIMIT 100",
      [nativeMemoryScope(input), candidate.principalId, operation.skillId, operation.content],
    );
    const records: MemoryCandidate[] = rows.map((row: { payload: string }) => JSON.parse(row.payload));
    const peers = records.filter(
      (peer) =>
        peer.input?.operation.type === 'propose-improvement' &&
        peer.principalId === candidate.principalId &&
        peer.input.operation.skillId === operation.skillId &&
        peer.input.operation.content === operation.content &&
        peer.input.evidenceStatus === 'supported' &&
        !peer.input.claims.some((claim) => claim.basis === 'hypothesis') &&
        peer.state !== 'discarded',
    );
    const references = [...new Map(peers.flatMap((peer) => peer.sourceReferences ?? []).map((ref) => [ref.sourceId, ref])).values()];
    if (new Set(references.map((ref) => ref.episodeKey)).size < 2) return candidate;
    const allowed = new Set(candidate.input.claims.map((claim) => claim.text));
    const matching = peers.filter((peer) => peer.input!.claims.every((claim) => allowed.has(claim.text)));
    const mergedReferences = [...new Map(matching.flatMap((peer) => peer.sourceReferences ?? []).map((ref) => [ref.sourceId, ref])).values()];
    if (new Set(mergedReferences.map((ref) => ref.episodeKey)).size < 2) return candidate;
    return runSerializedTransaction(this.db, async (manager) => {
      for (const peer of matching) await this.assertSources(manager, peer);
      const current = await this.get(input, candidate.id);
      if (!current || current.revision !== candidate.revision || current.state !== 'pending')
        throw new Error('Candidate changed during procedure accumulation');
      const claims = candidate.input!.claims.map((claim) => ({
        ...claim,
        sourceIds: [
          ...new Set(matching.flatMap((peer) => peer.input!.claims.filter((other) => other.text === claim.text).flatMap((other) => other.sourceIds))),
        ].sort(),
      }));
      const next = {
        ...current,
        input: { ...current.input!, claims },
        sourceIds: [...new Set(claims.flatMap((claim) => claim.sourceIds))].sort(),
        sourceReferences: mergedReferences,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
      };
      await manager.query('UPDATE memory_candidates SET revision=?,payload=? WHERE id=? AND revision=?', [
        next.revision,
        JSON.stringify(next),
        current.id,
        current.revision,
      ]);
      return next;
    });
  }
  async extractionComplete(batchId: string) {
    await this.initialize();
    const [row] = await this.db.query('SELECT payload FROM memory_candidate_extractions WHERE batch_id=?', [batchId]);
    return row ? JSON.parse(row.payload) : null;
  }
  async transition(input: ResolveMemoryStoreInput, id: string, expectedRevision: number, state: MemoryCandidateState, result: MemoryCandidate['result']) {
    await this.initialize();
    return runSerializedTransaction(this.db, async (manager) => {
      const [row] = await manager.query('SELECT payload FROM memory_candidates WHERE scope=? AND id=?', [nativeMemoryScope(input), id]);
      if (!row) throw new Error('Candidate not found');
      const current: MemoryCandidate = JSON.parse(row.payload);
      if (current.revision !== expectedRevision) throw new Error('Candidate revision changed');
      if (!current.input || current.state === 'discarded' || current.state === 'consolidated') throw new Error('Candidate is terminal');
      const next = { ...current, state, result, revision: current.revision + 1, updatedAt: new Date().toISOString() };
      await manager.query('UPDATE memory_candidates SET state=?,revision=?,payload=? WHERE id=? AND revision=?', [
        state,
        next.revision,
        JSON.stringify(next),
        id,
        expectedRevision,
      ]);
      return next;
    });
  }
  async resolve(input: ResolveMemoryStoreInput, options: { id: string; expectedRevision: number; resolution: 'retry' | 'discard'; revisedInput?: unknown }) {
    const candidate = await this.get(input, options.id);
    if (!candidate?.input || candidate.state !== 'awaiting-resolution' || candidate.revision !== options.expectedRevision)
      throw new Error('Candidate resolution revision changed');
    await this.assertSources(this.db.manager, candidate);
    const value = options.revisedInput === undefined ? candidate.input : MemoryCandidateInputSchema.parse(options.revisedInput);
    if (JSON.stringify([...new Set(value.claims.flatMap((claim) => claim.sourceIds))].sort()) !== JSON.stringify([...candidate.sourceIds].sort()))
      throw new Error('Candidate review cannot add or remove evidence');
    await this.domains.assertLinks(input, value.domainId, [
      ...value.skillIds,
      ...(value.operation.type === 'propose-improvement' ? [value.operation.skillId] : []),
    ]);
    return runSerializedTransaction(this.db, async (manager) => {
      await this.assertSources(manager, candidate);
      const current = await this.get(input, candidate.id);
      if (!current || current.revision !== candidate.revision) throw new Error('Candidate changed during review');
      const next = {
        ...current,
        input: value,
        state: options.resolution === 'discard' ? 'discarded' : 'pending',
        result: options.resolution === 'discard' ? { reason: 'explicitly-discarded' } : null,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
      };
      await manager.query('UPDATE memory_candidates SET state=?,revision=?,payload=? WHERE id=? AND revision=?', [
        next.state,
        next.revision,
        JSON.stringify(next),
        next.id,
        current.revision,
      ]);
      return next;
    });
  }
  async assertSources(manager: EntityManager, candidate: MemoryCandidate, authorizedProjectPrincipal?: string) {
    const settings = await manager.getRepository(UserSettingsEntity).findOne({ where: {}, select: { id: true, activeAccountId: true } });
    if (
      !settings ||
      resolvePrivateMemoryPrincipal(settings) !==
        (candidate.scope.startsWith('project:') && authorizedProjectPrincipal ? authorizedProjectPrincipal : candidate.principalId)
    )
      throw new Error('Candidate account changed');
    for (const id of candidate.sourceIds) {
      const reference = candidate.sourceReferences?.find((reference) => reference.sourceId === id);
      const batch = await manager.getRepository(CurationBatchEntity).findOneBy({ id: reference?.batchId ?? candidate.batchId });
      if (!batch || batch.state === 'cancelled' || batch.authority.principalId !== candidate.principalId) throw new Error('Candidate source batch revoked');
      const source = await manager.getRepository(HistorySourceEntity).findOneBy({ id, principalId: candidate.principalId });
      const expected = batch.sources.find((source) => source.id === id);
      if (
        !source ||
        source.state !== 'available' ||
        !expected ||
        source.hash !== expected.hash ||
        (candidate.scope.startsWith('project:') && source.projectId !== candidate.scope.slice(8))
      )
        throw new Error('Candidate evidence revoked');
    }
    const [row] = await manager.query('SELECT payload FROM memory_candidates WHERE id=?', [candidate.id]);
    if (!row || JSON.parse(row.payload).input === null || JSON.parse(row.payload).state === 'discarded') throw new Error('Candidate was removed');
  }
}
/** Executed in the source tombstone transaction, even when no runtime service
 * has yet been instantiated. Retain only content-free replay blockers. */
export async function redactDeletedMemoryCandidates(manager: EntityManager, principalId: string, sourceIds: string[]) {
  const [nativeTable] = await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='native_memories'");
  if (nativeTable)
    for (const row of await manager.query('SELECT * FROM native_memories WHERE deleted=0')) {
      const record = JSON.parse(row.payload);
      if (!record.sourceIds?.some((id: string) => sourceIds.includes(id))) continue;
      if (record.metadata) record.metadata = { ...record.metadata, validity: 'review' };
      else record.metadata = { kind: 'context', validity: 'review', claims: [] };
      record.revision = Number(row.revision) + 1;
      await manager.query('UPDATE native_memories SET revision=?,payload=? WHERE scope=? AND path=?', [
        record.revision,
        JSON.stringify(record),
        row.scope,
        row.path,
      ]);
      await manager.query('INSERT INTO native_memory_outbox VALUES (?,?,?) ON CONFLICT(scope,path) DO UPDATE SET revision=excluded.revision', [
        row.scope,
        row.path,
        record.revision,
      ]);
    }
  if (manager.connection.hasMetadata(ImprovementProposalEntity)) {
    await manager.query(
      'CREATE TABLE IF NOT EXISTS memory_skill_source_review (skill_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, proposal_id TEXT NOT NULL)',
    );
    for (const proposal of await manager.getRepository(ImprovementProposalEntity).find()) {
      const promotion = proposal.proposedChange?.memoryPromotion as { principalId?: string; sourceIds?: string[] } | undefined;
      if (promotion?.principalId !== principalId || !promotion.sourceIds?.some((id) => sourceIds.includes(id))) continue;
      if (proposal.status === ImprovementProposalStatus.APPLIED && proposal.targetId && proposal.projectId)
        await manager.query('INSERT OR REPLACE INTO memory_skill_source_review VALUES (?,?,?)', [proposal.targetId, proposal.projectId, proposal.id]);
      proposal.proposedChange = null;
      proposal.rationale = null;
      proposal.validationPlan = null;
      proposal.riskAssessment = null;
      proposal.title = 'Memory-derived proposal requires source review';
      proposal.metadata = { sourceDeleted: true };
      if (proposal.status === ImprovementProposalStatus.PENDING) proposal.status = ImprovementProposalStatus.REJECTED;
      await manager.getRepository(ImprovementProposalEntity).save(proposal);
    }
  }
  const [table] = await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='memory_candidates'");
  if (!table) return;
  const [runs] = await manager.query("SELECT name FROM sqlite_master WHERE type='table' AND name='memory_engine_runs'");
  if (runs)
    for (const row of await manager.query('SELECT id,revision,payload FROM memory_engine_runs')) {
      const run = JSON.parse(row.payload);
      if (run.principalId !== principalId || !run.sourceIds?.some((id: string) => sourceIds.includes(id))) continue;
      run.state = 'cancelled';
      run.checkpoint = { sourceDeleted: true };
      run.revision = Number(row.revision) + 1;
      await manager.query('UPDATE memory_engine_runs SET revision=?,payload=? WHERE id=?', [run.revision, JSON.stringify(run), row.id]);
    }
  const rows = await manager.query('SELECT id,payload FROM memory_candidates');
  for (const row of rows) {
    const value: MemoryCandidate = JSON.parse(row.payload);
    if (value.principalId !== principalId || !value.sourceIds.some((id) => sourceIds.includes(id))) continue;
    const redacted = {
      ...value,
      input: null,
      result: { reason: 'source-deleted' },
      state: 'discarded',
      revision: value.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    await manager.query('UPDATE memory_candidates SET state=?,revision=?,payload=? WHERE id=?', [
      'discarded',
      redacted.revision,
      JSON.stringify(redacted),
      row.id,
    ]);
  }
}
