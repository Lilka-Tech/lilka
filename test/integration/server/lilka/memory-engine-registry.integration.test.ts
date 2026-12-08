import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { MEMORY_ENGINE_PORTABLE_PATH, MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';
import { MemoryBackendKind, MemoryStoreScopeType, type ResolveMemoryStoreInput } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { encodeNativeMemory, NativeMemoryProjectionService } from '@/server/lilka/memories/domain/services/native-memory-projection.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';

let root: string,
  db: DataSource,
  engines: MemoryEngineStoreService,
  native: NativeMemoryStoreService,
  projection: NativeMemoryProjectionService,
  input: ResolveMemoryStoreInput;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'memory-engine-registry-'));
  db = await new DataSource({ type: 'sqlite', database: join(root, 'db.sqlite'), entities: [] }).initialize();
  engines = new MemoryEngineStoreService(db);
  native = new NativeMemoryStoreService(db);
  projection = new NativeMemoryProjectionService(native, engines);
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
describe('memory engine registry', () => {
  it('creates independent scope defaults once, protects private ownership and survives reopen', async () => {
    const a = user('22222222-2222-4222-8222-222222222222'),
      b = user('33333333-3333-4333-8333-333333333333');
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
    const firstAgency = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      secondAgency = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const second = {
      ...input,
      scope: { ...input.scope, id: '22222222-2222-4222-8222-222222222222' },
      project: { ...input.project!, id: '22222222-2222-4222-8222-222222222222' },
    };
    await db.query('INSERT INTO agency_entity VALUES (?,?,?)', [firstAgency, input.scope.id, 'Memory Extraction']);
    await db.query('INSERT INTO agency_entity VALUES (?,?,?)', [secondAgency, second.scope.id, 'Memory Extraction']);
    const first = await engines.ensureBinding(input),
      other = await engines.ensureBinding(second);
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
    const initial = await engines.read(input),
      run = await engines.beginRun(input, { originKey: 'response-1', principalId: 'owner', kind: 'extraction' });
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
    const a = await engines.createDraft(input, { requestKey: 'migration:once' }),
      b = await engines.createDraft(input, { requestKey: 'migration:once' });
    expect(a.id).toBe(b.id);
    expect(await engines.listDrafts(input)).toHaveLength(1);
  });
});
describe('engine configuration projection through native reconciliation', () => {
  it('writes project configuration outside memory and never exports private owner/run/source IDs', async () => {
    const privateInput = user('22222222-2222-4222-8222-222222222222');
    await engines.createDraft(privateInput);
    expect(await engines.portable(privateInput)).toBeNull();
    await engines.beginRun(input, { originKey: 'private-evidence', principalId: 'private-owner', sourceIds: ['private-source'], kind: 'extraction' });
    const status = await projection.reconcile(input);
    expect(status.pending).toBe(0);
    const text = await readFile(join(root, '.agents', 'memories', MEMORY_ENGINE_PORTABLE_PATH), 'utf8');
    expect(text).not.toContain('private-owner');
    expect(text).not.toContain('private-source');
    expect(text).not.toContain(privateInput.scope.id);
    expect((await projection.engineStatus(input)).pending).toBe(0);
  });
  it('pauses configuration projection with Harness sync and preserves external divergent edits', async () => {
    await projection.reconcile(input);
    const path = join(root, '.agents', 'memories', MEMORY_ENGINE_PORTABLE_PATH);
    const before = await readFile(path, 'utf8');
    input.project!.harnessSharingEnabled = false;
    await engines.configure(input, { expectedRevision: 1, configuration: { enabled: false, maxCandidates: 5, maxCharacters: 10000 } });
    await projection.reconcile(input);
    expect(await readFile(path, 'utf8')).toBe(before);
    const external = JSON.parse(before);
    external.configuration.maxCandidates = 6;
    await writeFile(path, JSON.stringify(external, null, 2) + '\n');
    input.project!.harnessSharingEnabled = true;
    await projection.reconcile(input);
    expect((await projection.engineStatus(input)).conflict).not.toBeNull();
    expect(await readFile(path, 'utf8')).toContain('6');
    await projection.resolveEngineConflict(input, { resolution: 'database', expectedBindingRevision: 2 });
    expect((await projection.engineStatus(input)).conflict).toBeNull();
  });
  it('keeps a configuration mutation pending when it races projection acknowledgement', async () => {
    await projection.reconcile(input);
    await engines.configure(input, { expectedRevision: 1, configuration: { enabled: false, maxCandidates: 5, maxCharacters: 10000 } });
    const filesystem = (projection as unknown as { fs: { writeTextAtomic: (...args: any[]) => Promise<void> } }).fs;
    const original = filesystem.writeTextAtomic.bind(filesystem);
    let mutated = false;
    filesystem.writeTextAtomic = async (...args) => {
      await original(...args);
      if (!mutated && args[1] === MEMORY_ENGINE_PORTABLE_PATH) {
        mutated = true;
        await engines.configure(input, { expectedRevision: 2, configuration: { enabled: true, maxCandidates: 7, maxCharacters: 11000 } });
      }
    };
    await projection.reconcile(input);
    expect((await projection.engineStatus(input)).pending).toBe(1);
    expect(JSON.parse(await readFile(join(root, '.agents', 'memories', MEMORY_ENGINE_PORTABLE_PATH), 'utf8')).configuration.maxCandidates).toBe(5);
    filesystem.writeTextAtomic = original;
    await projection.reconcile(input);
    expect((await projection.engineStatus(input)).pending).toBe(0);
    expect(JSON.parse(await readFile(join(root, '.agents', 'memories', MEMORY_ENGINE_PORTABLE_PATH), 'utf8')).configuration.maxCandidates).toBe(7);
  });
  it('keeps an explicit file conflict choice awaiting review and clears review when files return to the database state', async () => {
    await projection.reconcile(input);
    const path = join(root, '.agents', 'memories', MEMORY_ENGINE_PORTABLE_PATH);
    const external = JSON.parse(await readFile(path, 'utf8'));
    external.document.stages[0].prompt = 'Conflicting external instructions';
    await engines.configure(input, { expectedRevision: 1, configuration: { enabled: true, maxCandidates: 4, maxCharacters: 12000 } });
    await writeFile(path, JSON.stringify(external, null, 2));
    await projection.reconcile(input);
    expect((await projection.engineStatus(input)).conflict).not.toBeNull();
    await projection.resolveEngineConflict(input, { resolution: 'file', expectedBindingRevision: 2 });
    await projection.reconcile(input);
    const review = await projection.engineStatus(input);
    expect(review.requiresReview).toBe(true);
    expect(review.conflict).toBeNull();
    await writeFile(path, (await engines.portable(input))!);
    await projection.reconcile(input);
    expect((await projection.engineStatus(input)).requiresReview).toBe(false);
  });
  it('preserves SQLite evidence on title edits and refuses evidence forged in portable headers', async () => {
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
    const forged = original.replace('"claims":[]', '"claims":' + JSON.stringify(memory.metadata!.claims));
    await writeFile(path, forged);
    expect((await projection.reconcile(input)).errors.length).toBeGreaterThan(0);
    expect((await native.read(input, memory.path))?.title).toBe('Edited title');
  });
  it('imports semantic engine changes as reviewable drafts and activates only after evaluated approval', async () => {
    await mkdir(join(root, '.agents', 'memories', 'memory-engines'), { recursive: true });
    const effective = await engines.read(input),
      portable = JSON.parse((await engines.portable(input))!);
    portable.document.stages[0].prompt = 'Project custom extraction';
    await writeFile(join(root, '.agents', 'memories', MEMORY_ENGINE_PORTABLE_PATH), JSON.stringify(portable, null, 2) + '\n');
    await projection.reconcile(input);
    const status = await projection.engineStatus(input);
    expect(status.requiresReview).toBe(true);
    expect((await engines.read(input)).revision.id).toBe(effective.revision.id);
    const approved = await publish(input, status.draftId!);
    await engines.activate(input, {
      engineId: approved.revision.engineId,
      revisionId: approved.revision.id,
      expectedBindingRevision: 1,
      evaluationId: approved.evaluation.id,
      requestKey: 'import-approved',
    });
    await projection.reconcile(input);
    expect((await projection.engineStatus(input)).requiresReview).toBe(false);
    expect((await engines.read(input)).revision.document.stages[0].prompt).toBe('Project custom extraction');
  });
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
  const original = await native.write(input, { path: 'facts/evidence.md', body: 'supported', metadata: { kind: 'decision', validity: 'current', claims: [] } });
  const edited = await native.write(input, { path: original.path, body: 'unsupported edit', expectedRevision: original.revision });
  expect(edited.metadata?.validity).toBe('review');
});
