import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryCandidateService, redactDeletedMemoryCandidates } from '@/server/lilka/memories/domain/services/memory-candidate.service';
import { MemoryCandidateWorker } from '@/server/lilka/memories/domain/services/memory-candidate-worker.service';
import { MemoryDomainService } from '@/server/lilka/memories/domain/services/memory-domain.service';
import { MemoryEnginePipelineService } from '@/server/lilka/memories/domain/services/memory-engine-pipeline.service';
import { MemoryEngineRetrievalService } from '@/server/lilka/memories/domain/services/memory-engine-retrieval.service';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { encodeNativeMemory, NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';
import { NotificationEntity } from '@/server/lilka/notifications/domain/entities/notification.entity';
import { NotificationRepository } from '@/server/lilka/notifications/domain/repositories/notification.repository';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';

describe('Memory engine registry and native evidence projection', () => {
  let root: string;
  let db: DataSource;
  let engines: MemoryEngineStoreService;
  let native: NativeMemoryStoreService;
  let projection: NativeMemoryProjectionService;
  let input: ResolveMemoryStoreInput;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'memory-engine-registry-'));
    db = await new DataSource({ type: 'sqlite', database: join(root, 'db.sqlite'), entities: [] }).initialize();
    engines = new MemoryEngineStoreService(db);
    native = new NativeMemoryStoreService(db);
    projection = new NativeMemoryProjectionService(native);
    input = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: MemoryStoreScopeType.PROJECT, id: '11111111-1111-4111-8111-111111111111' },
      project: { id: '11111111-1111-4111-8111-111111111111', localFolderPath: root, harnessSharingEnabled: true },
    };
  });

  afterEach(async () => {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  });

  const user = (id: string): ResolveMemoryStoreInput => ({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id } });

  async function publish(scope: ResolveMemoryStoreInput, draftId: string) {
    const draft = await engines.readDraft(scope, draftId);
    if (!draft) throw new Error('Missing test draft');
    const evaluation = await engines.createEvaluation(scope, {
      draftId,
      draftDigest: draft.digest,
      draftRevision: draft.revision,
      fixtureVersion: 'sanitized-fixtures-v1',
      passed: true,
      report: { violations: 0 },
    });
    const revision = await engines.publishDraft(scope, { draftId, evaluationId: evaluation.id });
    return { draft, evaluation, revision };
  }

  it('creates independent scope defaults once, protects private ownership and survives reopen', async () => {
    const a = user('22222222-2222-4222-8222-222222222222');
    const b = user('33333333-3333-4333-8333-333333333333');
    const original = await engines.ensureBinding(a);
    expect((await engines.ensureBinding(a)).binding.revision).toBe(1);
    const project = await engines.ensureBinding(input);
    expect(project.revision.document.selection.personalKnowledge).toBe(false);
    expect(original.revision.document.selection.personalKnowledge).toBe(true);
    const privateDraft = await engines.createDraft(a);
    await expect(engines.createDraft(b, { engineId: privateDraft.engineId })).rejects.toThrow('another scope');
    expect(await engines.readDraft(b, privateDraft.id)).toBeNull();
    const changed = await engines.configure(a, { expectedRevision: 1, configuration: { enabled: false, maxCandidates: 4, maxCharacters: 12000 } });
    expect((await new MemoryEngineStoreService(db).ensureBinding(a)).binding).toEqual(changed.binding);
    expect((await engines.ensureBinding(b)).binding.configuration.enabled).toBe(true);
  });

  it('persists each fresh project default with its own seeded agency instead of the foreign global ID', async () => {
    await db.query('CREATE TABLE agency_entity (id TEXT PRIMARY KEY, projectId TEXT, name TEXT)');
    const firstAgency = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const secondAgency = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const second = {
      ...input,
      scope: { ...input.scope, id: '22222222-2222-4222-8222-222222222222' },
      project: { ...input.project!, id: '22222222-2222-4222-8222-222222222222' },
    };
    await db.query('INSERT INTO agency_entity VALUES (?,?,?)', [firstAgency, input.scope.id, 'Memory Extraction']);
    await db.query('INSERT INTO agency_entity VALUES (?,?,?)', [secondAgency, second.scope.id, 'Memory Extraction']);
    const first = await engines.ensureBinding(input);
    const other = await engines.ensureBinding(second);
    expect(first.definition.ownerId).toBe(input.scope.id);
    expect(other.definition.ownerId).toBe(second.scope.id);
    expect(first.revision.document.stages[0].options.agencyId).toBe(firstAgency);
    expect(other.revision.document.stages[0].options.agencyId).toBe(secondAgency);
    await db.query('UPDATE agency_entity SET name=? WHERE id=?', ['Renamed customization', firstAgency]);
    const reopened = await new MemoryEngineStoreService(db).read(input);
    expect(reopened.binding).toEqual(first.binding);
    expect(reopened.revision.document.stages[0].options.agencyId).toBe(firstAgency);
    await expect(engines.createDraft(second, { engineId: first.definition.id })).rejects.toThrow('another scope');
  });

  it('invalidates old evaluations after editing and activates by CAS without changing existing run snapshots', async () => {
    const initial = await engines.read(input);
    const run = await engines.beginRun(input, { originKey: 'response-1', principalId: 'owner', kind: 'extraction' });
    const draft = await engines.createDraft(input);
    const evaluation = await engines.createEvaluation(input, {
      draftId: draft.id,
      draftDigest: draft.digest,
      draftRevision: 1,
      fixtureVersion: 'fixtures-v1',
      passed: true,
      report: {},
    });
    const document = structuredClone(draft.document);
    document.stages[0].prompt = 'Improved extraction rule';
    const updated = await engines.updateDraft(input, { draftId: draft.id, expectedRevision: 1, document });
    await expect(engines.publishDraft(input, { draftId: draft.id, evaluationId: evaluation.id })).rejects.toThrow('evaluation');
    await expect(engines.updateDraft(input, { draftId: draft.id, expectedRevision: 1, document })).rejects.toThrow('revision');
    const approved = await publish(input, updated.id);
    expect((await engines.publishDraft(input, { draftId: draft.id, evaluationId: approved.evaluation.id })).id).toBe(approved.revision.id);
    const options = {
      engineId: approved.revision.engineId,
      revisionId: approved.revision.id,
      expectedBindingRevision: 1,
      evaluationId: approved.evaluation.id,
      requestKey: 'proposal-1',
    };
    expect((await engines.activate(input, options)).binding.revision).toBe(2);
    expect((await engines.activate(input, options)).binding.revision).toBe(2);
    expect((await engines.readRun(input, run.id))?.snapshot.document).toEqual(initial.revision.document);
    expect((await engines.beginRun(input, { originKey: 'response-1', principalId: 'owner', kind: 'extraction' })).id).toBe(run.id);
    expect((await engines.beginRun(input, { originKey: 'response-2', principalId: 'owner', kind: 'extraction' })).revisionId).toBe(approved.revision.id);
  });

  it('never accepts arbitrary executors or scripts and supports concurrent run checkpoints with CAS', async () => {
    const { revision } = await engines.read(input);
    const invalid = { ...revision.document, stages: [{ ...revision.document.stages[0], executor: 'javascript', code: 'return process.env' }] };
    expect(MemoryEngineDocumentSchema.safeParse(invalid).success).toBe(false);
    const run = await engines.beginRun(input, { originKey: 'run-cas', principalId: 'actor', kind: 'consolidation' });
    const results = await Promise.allSettled([
      engines.updateRun(input, { runId: run.id, expectedRevision: 1, state: 'running', checkpoint: { stage: 'a' } }),
      engines.updateRun(input, { runId: run.id, expectedRevision: 1, state: 'running', checkpoint: { stage: 'b' } }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    await expect(engines.readRun(user('22222222-2222-4222-8222-222222222222'), run.id)).resolves.toBeNull();
  });

  it('freezes evaluated executable bindings in published revisions and rejects a different evaluation snapshot', async () => {
    const draft = await engines.createDraft(input);
    const bindings = [
      {
        stepId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        agencyId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        stage: 'classify' as const,
        systemPrompt: 'Evaluated prompt',
      },
    ];
    const evaluation = await engines.createEvaluation(input, {
      draftId: draft.id,
      draftDigest: draft.digest,
      draftRevision: draft.revision,
      fixtureVersion: 'fixtures-v1',
      passed: true,
      report: { executorSnapshot: bindings },
    });
    const revision = await engines.publishDraft(input, { draftId: draft.id, evaluationId: evaluation.id });
    expect(revision.executionBindings).toEqual(bindings);
    await engines.activate(input, {
      engineId: revision.engineId,
      revisionId: revision.id,
      expectedBindingRevision: 1,
      evaluationId: evaluation.id,
      requestKey: 'snapshot-approved',
    });
    const run = await engines.beginRun(input, { originKey: 'immutable-executor', principalId: 'actor', kind: 'extraction' });
    expect(run.snapshot.executionBindings).toEqual(bindings);
    const rollback = await engines.createDraft(input, { sourceRevisionId: revision.id });
    expect(rollback.executionBindings).toEqual(bindings);
    expect(rollback.sourceRevisionId).toBe(revision.id);
    await expect(engines.createDraft(user('22222222-2222-4222-8222-222222222222'), { sourceRevisionId: revision.id })).rejects.toThrow('another scope');
    const changed = await engines.createEvaluation(input, {
      draftId: draft.id,
      draftDigest: draft.digest,
      draftRevision: draft.revision,
      fixtureVersion: 'fixtures-v1',
      passed: true,
      report: { executorSnapshot: [{ ...bindings[0], systemPrompt: 'Changed graph' }] },
    });
    await expect(engines.publishDraft(input, { draftId: draft.id, evaluationId: changed.id })).rejects.toThrow('snapshot changed');
    expect((await engines.readRun(input, run.id))?.snapshot.executionBindings).toEqual(bindings);
  });

  it('rejects stale private account mutations and rolls back when authorization is revoked before commit', async () => {
    const privateScope = user('22222222-2222-4222-8222-222222222222');
    await engines.ensureBinding(privateScope);
    await db.query('CREATE TABLE user_settings_entity (id TEXT PRIMARY KEY, activeAccountId TEXT)');
    await db.query('INSERT INTO user_settings_entity VALUES (?,?)', ['offline', 'another-account']);
    await expect(
      engines.configure(privateScope, { expectedRevision: 1, configuration: { enabled: false, maxCandidates: 2, maxCharacters: 10000 } }),
    ).rejects.toThrow('account changed');
    await expect(engines.createDraft(privateScope)).rejects.toThrow('account changed');
    await db.query('UPDATE user_settings_entity SET activeAccountId=?', [privateScope.scope.id]);
    let checks = 0;
    await expect(
      engines.configure(privateScope, {
        expectedRevision: 1,
        configuration: { enabled: false, maxCandidates: 2, maxCharacters: 10000 },
        authorize: async () => {
          if (++checks === 2) throw new Error('authority revoked');
        },
      }),
    ).rejects.toThrow('revoked');
    expect((await engines.read(privateScope)).binding.revision).toBe(1);
    expect((await engines.read(privateScope)).binding.configuration.enabled).toBe(true);
    const draft = await engines.createDraft(privateScope);
    const approved = await publish(privateScope, draft.id);
    await db.query('UPDATE user_settings_entity SET activeAccountId=?', ['another-account']);
    await expect(
      engines.activate(privateScope, {
        engineId: approved.revision.engineId,
        revisionId: approved.revision.id,
        expectedBindingRevision: 1,
        evaluationId: approved.evaluation.id,
        requestKey: 'stale-account',
      }),
    ).rejects.toThrow('account changed');
    const row = await db.query('SELECT revision FROM memory_engine_bindings WHERE scope=?', [`user:${privateScope.scope.id}`]);
    expect(row[0].revision).toBe(1);
  });

  it('pins dispatch configuration before attaching evidence exactly once', async () => {
    const run = await engines.beginRun(input, { originKey: 'captured-dispatch', principalId: 'actor', kind: 'extraction' });
    await engines.configure(input, { expectedRevision: 1, configuration: { enabled: false, maxCandidates: 3, maxCharacters: 10000 } });
    const attached = await engines.attachRunSources(input, { runId: run.id, principalId: 'actor', sourceIds: ['source-a'] });
    expect(attached.snapshot.configuration.enabled).toBe(true);
    expect(attached.revision).toBe(2);
    expect((await engines.attachRunSources(input, { runId: run.id, principalId: 'actor', sourceIds: ['source-a'] })).revision).toBe(2);
    expect((await engines.beginRun(input, { originKey: 'captured-dispatch', principalId: 'actor', kind: 'extraction' })).sourceIds).toEqual(['source-a']);
    await expect(engines.attachRunSources(input, { runId: run.id, principalId: 'actor', sourceIds: ['source-b'] })).rejects.toThrow('already captured');
    await expect(engines.attachRunSources(input, { runId: run.id, principalId: 'another', sourceIds: ['source-a'] })).rejects.toThrow('authority');
    const empty = await engines.beginRun(input, { originKey: 'empty-evidence', principalId: 'actor', kind: 'extraction' });
    await engines.attachRunSources(input, { runId: empty.id, principalId: 'actor', sourceIds: [] });
    await expect(engines.attachRunSources(input, { runId: empty.id, principalId: 'actor', sourceIds: ['late-source'] })).rejects.toThrow('already captured');
  });

  it('rejects engine documents that could not roundtrip within portable byte limits', async () => {
    const effective = await engines.read(input);
    const document = structuredClone(effective.revision.document);
    document.stages.forEach((stage) => {
      stage.prompt = '界'.repeat(24000);
    });
    expect(MemoryEngineDocumentSchema.safeParse(document).success).toBe(false);
    await expect(engines.createDraft(input, { document })).rejects.toThrow();
  });

  it('only exposes revisions owned by the requested scope and retains immutable rollback documents', async () => {
    const privateScope = user('22222222-2222-4222-8222-222222222222');
    const draft = await engines.createDraft(privateScope);
    const { revision } = await publish(privateScope, draft.id);
    expect(await engines.readRevision(input, revision.id)).toBeNull();
    expect((await engines.listRevisions(input)).some((value) => value.id === revision.id)).toBe(false);
    expect((await engines.readRevision(privateScope, revision.id))?.document).toEqual(draft.document);
    expect((await engines.listRevisions(privateScope)).some((value) => value.id === revision.id)).toBe(true);
  });

  it('returns one migration draft for duplicate request keys', async () => {
    const a = await engines.createDraft(input, { requestKey: 'migration:once' });
    const b = await engines.createDraft(input, { requestKey: 'migration:once' });
    expect(a.id).toBe(b.id);
    expect(await engines.listDrafts(input)).toHaveLength(1);
  });

  it('never writes memories/memory-engines/active.json into .agents and preserves SQLite evidence on title edits', async () => {
    const status = await projection.reconcile(input);
    expect(status.pending).toBe(0);
    await expect(lstat(join(root, '.agents', 'memories', 'memory-engines'))).rejects.toThrow();
    await expect(lstat(join(root, '.agents', 'memories', 'memory-engines', 'active.json'))).rejects.toThrow();

    const memory = await native.write(input, {
      path: 'facts/provenance.md',
      body: 'Supported fact',
      metadata: {
        kind: 'decision',
        validity: 'current',
        claims: [{ text: 'Supported fact', sourceIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'], basis: 'decision' }],
      },
    });
    await projection.reconcile(input);
    const path = join(root, '.agents', 'memories', memory.path);
    await writeFile(path, encodeNativeMemory({ ...memory, title: 'Edited title' }));
    await projection.reconcile(input);
    expect((await native.read(input, memory.path))?.metadata?.claims).toEqual(memory.metadata!.claims);
    const original = encodeNativeMemory({ ...memory, title: 'Forged title' });
    const forged = original.replace('"claims":[]', `"claims":${JSON.stringify(memory.metadata!.claims)}`);
    await writeFile(path, forged);
    expect((await projection.reconcile(input)).errors.length).toBeGreaterThan(0);
    expect((await native.read(input, memory.path))?.title).toBe('Edited title');
  });

  it('publishes native evidence and derived metadata in the same SQLite transaction and invalidates unsupported manual edits', async () => {
    await native.initialize();
    await db.query('CREATE TABLE publication_audit (id TEXT PRIMARY KEY)');
    await expect(
      native.write(input, {
        path: 'facts/evidence.md',
        body: 'supported',
        metadata: {
          kind: 'decision',
          validity: 'current',
          claims: [{ text: 'supported', sourceIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'], basis: 'decision' }],
        },
        authorize: async () => {},
        publish: async (manager) => {
          await manager.query("INSERT INTO publication_audit VALUES ('one')");
          throw new Error('audit publication failed');
        },
      }),
    ).rejects.toThrow('failed');
    expect(await native.read(input, 'facts/evidence.md')).toBeNull();
    expect(await db.query('SELECT * FROM publication_audit')).toHaveLength(0);
    const original = await native.write(input, {
      path: 'facts/evidence.md',
      body: 'supported',
      metadata: { kind: 'decision', validity: 'current', claims: [] },
    });
    const edited = await native.write(input, { path: original.path, body: 'unsupported edit', expectedRevision: original.revision });
    expect(edited.metadata?.validity).toBe('review');
  });
});

describe('Memory engine candidate pipeline and notification privacy', () => {
  it('resumes a persisted candidate after restart, deduplicates events, audits claims and refuses deleted sources', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-engine-pipeline-'));
    const entities = [UserSettingsEntity, HistorySourceEntity, HistorySettingEntity, CurationBatchEntity, MemoryCurationWriteEntity];
    let db = await new DataSource({ type: 'sqlite', database: join(root, 'test.sqlite'), entities, synchronize: true }).initialize();
    try {
      const principal = randomUUID();
      const sourceId = randomUUID();
      const taskId = randomUUID();
      await db.getRepository(UserSettingsEntity).save({ id: principal });
      await db.getRepository(HistorySettingEntity).save({
        principalId: principal,
        scopeType: 'user',
        scopeId: principal,
        deviceId: randomUUID(),
        policy: HistoryPolicySchema.parse({}),
        rules: [],
        version: 1,
        enabledAfter: new Date(),
      });
      await db.getRepository(HistorySourceEntity).save({
        id: sourceId,
        principalId: principal,
        deviceId: randomUUID(),
        sourceKey: 'synthetic-event',
        kind: 'conversation',
        policyVersion: 1,
        hash: 'a'.repeat(64),
        observedAt: new Date(),
        localDate: '2026-10-05',
        textPath: 'unused',
        byteSize: 0,
        state: 'available',
      });
      const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: principal } };
      let engines = new MemoryEngineStoreService(db);
      const run = await engines.beginRun(input, {
        originKey: 'event:1',
        originRunId: randomUUID(),
        principalId: principal,
        sourceIds: [sourceId],
        kind: 'extraction',
      });
      let batchId = randomUUID();
      const leaseToken = randomUUID();
      let authority = { principalId: principal, target: input.scope, batchId, policyVersion: 1, leaseToken, engineRunId: run.id };
      await db.getRepository(CurationBatchEntity).save({
        id: batchId,
        batchKey: randomUUID(),
        purpose: 'memory',
        authority,
        sources: [{ id: sourceId, kind: 'conversation', hash: 'a'.repeat(64), observedAt: new Date().toISOString(), localDate: '2026-10-05' }],
        state: 'running',
        leaseToken,
        leaseUntil: new Date(Date.now() + 600000),
      });
      const sources = { authorize: async () => ({ authority, batch: await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId }) }) } as any;
      let domains = new MemoryDomainService(db);
      let candidates = new MemoryCandidateService(db, sources, domains, engines);
      const submission = {
        kind: 'preference',
        knowledgeScope: 'personal',
        title: 'Review preference',
        claims: [{ text: 'Use concrete verification.', sourceIds: [sourceId], basis: 'user-declaration' }],
        reason: 'Reusable preference',
        skillIds: [],
        operation: { type: 'create', path: 'preferences/review.md', body: 'Use concrete verification.' },
      };
      const first = await candidates.publish(taskId, [submission]);
      const replay = await candidates.publish(taskId, [submission]);
      expect(replay.candidates).toEqual(first.candidates);
      expect((await candidates.list(input)).total).toBe(1);
      await db.destroy();
      db = await new DataSource({ type: 'sqlite', database: join(root, 'test.sqlite'), entities, synchronize: false }).initialize();
      engines = new MemoryEngineStoreService(db);
      domains = new MemoryDomainService(db);
      candidates = new MemoryCandidateService(db, sources, domains, engines);
      const task = { id: taskId, triggerExecution: { id: randomUUID(), curation: authority } };
      const taskDb = new Proxy(db, {
        get(target, key) {
          if (key === 'getRepository')
            return (entity: unknown) => (entity === TaskEntity ? { findOneBy: async () => task } : target.getRepository(entity as any));
          const value = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
      const store = new NativeMemoryStoreService(db);
      const gateway = { withStoreExclusive: async (_input: unknown, work: () => Promise<unknown>) => work() } as any;
      const pipeline = new MemoryEnginePipelineService(taskDb, candidates, engines, domains, store, gateway, {} as any);
      const worker = new MemoryCandidateWorker(candidates, { principal: async () => principal } as any, pipeline);
      await store.initialize();
      await db.query(
        "CREATE TRIGGER fail_engine_outbox BEFORE INSERT ON native_memory_outbox BEGIN SELECT RAISE(ABORT, 'injected publication interruption'); END",
      );
      await worker.tick();
      expect(await store.read(input, 'preferences/review.md')).toBeNull();
      expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(0);
      const interrupted = await candidates.get(input, first.candidates[0]!.id);
      expect(interrupted?.state).toBe('pending');
      expect(interrupted?.result?.reason).toBe('retryable-runtime-failure');
      await db.query('DROP TRIGGER fail_engine_outbox');
      await candidates.transition(input, interrupted!.id, interrupted!.revision, 'pending', null);
      await Promise.all([worker.tick(), worker.tick()]);
      await worker.tick();
      expect((await candidates.get(input, first.candidates[0]!.id))?.state).toBe('consolidated');
      expect((await store.read(input, 'preferences/review.md'))?.metadata?.claims[0]?.sourceIds).toEqual([sourceId]);
      expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(1);
      const retrieval = new MemoryEngineRetrievalService(engines, store, domains);
      expect((await retrieval.retrieve(input, { query: 'verification' })).records.length).toBe(1);
      await expect(retrieval.retrieve({ ...input, scope: { ...input.scope, id: randomUUID() } }, { query: 'verification' })).rejects.toThrow(
        'Active memory account changed',
      );
      const nextExtraction = async (originKey: string) => {
        const nextRun = await engines.beginRun(input, {
          originKey,
          originRunId: randomUUID(),
          principalId: principal,
          sourceIds: [sourceId],
          kind: 'extraction',
        });
        const previousBatch = await db.getRepository(CurationBatchEntity).findOneByOrFail({ id: batchId });
        batchId = randomUUID();
        authority = { ...authority, batchId, engineRunId: nextRun.id };
        await db.getRepository(CurationBatchEntity).save({ ...previousBatch, id: batchId, batchKey: randomUUID(), authority });
      };
      await nextExtraction('event:2');
      const observed = (await store.read(input, 'preferences/review.md'))!;
      const correction = {
        ...submission,
        kind: 'correction',
        claims: [{ ...submission.claims[0], text: 'Use reproducible verification.' }],
        operation: { type: 'replace', recordId: observed.id, expectedRevision: observed.revision + 1, body: 'Use reproducible verification.' },
      };
      const review = (await candidates.publish(taskId, [correction])).candidates[0]!;
      await worker.tick();
      const conflict = (await candidates.get(input, review.id))!;
      expect(conflict.state).toBe('awaiting-resolution');
      expect((await store.read(input, observed.path))?.body).toBe(observed.body);
      await expect(candidates.resolve(input, { id: conflict.id, expectedRevision: conflict.revision - 1, resolution: 'retry' })).rejects.toThrow(
        'revision changed',
      );
      await candidates.resolve(input, {
        id: conflict.id,
        expectedRevision: conflict.revision,
        resolution: 'retry',
        revisedInput: { ...correction, operation: { ...correction.operation, expectedRevision: observed.revision } },
      });
      await worker.tick();
      expect((await candidates.get(input, review.id))?.state).toBe('consolidated');
      expect((await store.read(input, observed.path))?.body).toBe('Use reproducible verification.');
      expect(await db.getRepository(MemoryCurationWriteEntity).count()).toBe(2);
      await nextExtraction('event:3');
      const invalid = { ...submission, operation: { type: 'create', path: 'preferences/removed.md', body: 'Use concrete verification.' } };
      const removed = await candidates.publish(taskId, [invalid]);
      await runSerializedTransaction(db, async (manager) => {
        await manager.getRepository(HistorySourceEntity).update(sourceId, { state: 'deleted' });
        await redactDeletedMemoryCandidates(manager, principal, [sourceId]);
      });
      await worker.tick();
      expect((await candidates.get(input, removed.candidates[0]!.id))?.input).toBeNull();
      expect(await store.read(input, 'preferences/removed.md')).toBeNull();
      await expect(candidates.publish(taskId, [invalid])).rejects.toThrow('Evidence changed');
      expect((await candidates.get(input, first.candidates[0]!.id))?.state).toBe('discarded');
      await worker.onModuleDestroy();
    } finally {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('isolates current and legacy USER engine notifications across account switches, counts and bulk writes', async () => {
    const db = await new DataSource({
      type: 'sqlite',
      database: ':memory:',
      entities: [NotificationEntity, UserSettingsEntity],
      synchronize: true,
    }).initialize();
    try {
      const settings = db.getRepository(UserSettingsEntity);
      const identity = await settings.save(settings.create({ activeAccountId: 'account-a' }));
      const raw = db.getRepository(NotificationEntity);
      const notices = new NotificationRepository(raw, { info() {} } as never);
      const publicNotice = await notices.create({ type: NotificationType.TASK_COMPLETED, title: 'Public project event' });
      const a = await notices.create({ type: NotificationType.IMPROVEMENT_PROPOSAL, title: 'Private engine A', metadata: { memoryPrincipalId: 'account-a' } });
      const legacyA = await notices.create({
        type: NotificationType.IMPROVEMENT_PROPOSAL,
        title: 'Legacy private A',
        metadata: { engineOwner: { type: 'user', id: 'account-a' }, evaluation: { report: { privatePrompt: 'A secret' } } },
      });
      const b = await notices.create({ type: NotificationType.IMPROVEMENT_PROPOSAL, title: 'Private engine B', metadata: { memoryPrincipalId: 'account-b' } });
      const legacyB = await notices.create({
        type: NotificationType.IMPROVEMENT_PROPOSAL,
        title: 'Legacy private B',
        metadata: { engineOwner: { type: 'user', id: 'account-b' }, evaluation: { report: { privatePrompt: 'B secret' } } },
      });
      expect((await notices.findAll()).map((row) => row.id).sort()).toEqual([publicNotice.id, a.id, legacyA.id].sort());
      expect(await notices.countUnread()).toBe(3);
      await notices.markAsRead(b.id);
      expect((await raw.findOneByOrFail({ id: b.id })).read).toBe(false);
      await notices.markAllAsRead();
      expect(await notices.countUnread()).toBe(0);
      expect((await raw.findOneByOrFail({ id: legacyB.id })).read).toBe(false);
      await settings.update(identity.id, { activeAccountId: 'account-b' });
      const visibleB = await notices.findAll();
      expect(visibleB.map((row) => row.id).sort()).toEqual([publicNotice.id, b.id, legacyB.id].sort());
      expect(JSON.stringify(visibleB)).not.toContain('A secret');
      expect(await notices.countUnread()).toBe(2);
      await notices.markAllAsRead();
      expect(await notices.countUnread()).toBe(0);
      await settings.update(identity.id, { activeAccountId: null });
      const offline = await notices.create({
        type: NotificationType.IMPROVEMENT_PROPOSAL,
        title: 'Offline private',
        metadata: { memoryPrincipalId: identity.id },
      });
      expect((await notices.findAll({ unreadOnly: true })).map((row) => row.id)).toEqual([offline.id]);
      await settings.update(identity.id, { activeAccountId: 'account-a' });
      expect(await notices.countUnread()).toBe(0);
      await notices.markAsRead(offline.id);
      expect((await raw.findOneByOrFail({ id: offline.id })).read).toBe(false);
    } finally {
      await db.destroy();
    }
  });
});
