import { expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { reconcilePortableResource } from '@/server/lilka/harness/portable/portable-reconciler';
import { withPortableRootLock } from '@/server/lilka/harness/portable/portable-root-lock';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

it('does not delete another installation resource when attaching without a local checkpoint', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-sharing-baseline-'));
  try {
    const fs = new PortableFilesystem();
    const manifests = new PortableManifestStore(fs);
    const projection = new PortableConfigurationProjectionService(new PortableConfigurationStore(fs));
    const service = new PortableConfigurationReconciliationService(new PortableConfigurationImportService(fs), projection, manifests, fs);
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [
          {
            ref: 'agent:shared',
            name: 'Shared',
            description: '',
            type: 'internal',
            systemPrompt: 'preserve me',
            toolUseMode: 'progressive',
            skillUseMode: 'progressive',
            mcpUseMode: 'progressive',
            toolExecutionMode: 'sync',
            modelRef: null,
            executionSequence: [],
            toolPermissionRefs: [],
            mcpRefs: [],
            skillRefs: [],
          },
        ],
      },
    });
    await projection.project(root, snapshot);
    for (let attempt = 0; attempt < 5; attempt++) {
      const preview = await service.previewSnapshot(snapshot);
      expect(preview[0]?.bytes).toBeGreaterThan(0);
    }
    const manifest = {
      schemaVersion: 1 as const,
      project: { id: 'origin' },
      resources: [],
      aliases: {},
      tombstones: [],
      extensions: {},
      checkpoint: { reconciledAt: null, revision: 0 },
      migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
    };
    const indexed = await service.reconcile(root, snapshot, manifest);
    await manifests.write(root, indexed.manifest);
    const adopted = await service.reconcile(root, ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT), indexed.manifest, []);
    expect(adopted.snapshot.harness.agents).toHaveLength(1);
    expect(adopted.snapshot.meta.linkedAgentRefs).toContain('agent:shared');
    expect(adopted.deletions).toBe(0);
    expect(await readFile(join(root, 'lilka-agents/shared/agent.md'), 'utf8')).toContain('preserve me');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps private checkpoints through two-way edits and preserves both concurrent candidates', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-sharing-cycle-'));
  const localRoot = await mkdtemp(join(tmpdir(), 'lilka-sharing-private-'));
  const previousDataRoot = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = localRoot;
  try {
    const fs = new PortableFilesystem();
    const manifests = new PortableManifestStore(fs);
    const projection = new PortableConfigurationProjectionService(new PortableConfigurationStore(fs));
    const service = new PortableConfigurationReconciliationService(new PortableConfigurationImportService(fs), projection, manifests, fs);
    await manifests.write(root, {
      schemaVersion: 1,
      project: { id: 'portable-origin' },
      resources: [],
      aliases: {},
      tombstones: [],
      extensions: {},
      checkpoint: { reconciledAt: null, revision: 0 },
      migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
    });
    const instances = {
      a: ProjectSnapshotSchema.parse({
        ...EMPTY_PROJECT_SNAPSHOT,
        harness: {
          ...EMPTY_PROJECT_SNAPSHOT.harness,
          agents: [{ ref: 'agent:shared', name: 'Shared', description: '', type: 'internal', systemPrompt: 'original', modelRef: null }],
        },
      }),
      b: ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT),
    };
    const sync = (name: 'a' | 'b') =>
      withPortableRootLock(root, () =>
        service.synchronize(
          root,
          `local-project-${name}`,
          async () => structuredClone(instances[name]),
          async (value) => {
            instances[name] = value;
          },
        ),
      );
    await sync('a');
    await sync('b');
    expect(instances.b.harness.agents[0]?.systemPrompt).toBe('original');
    expect(instances.b.meta.linkedAgentRefs).toContain('agent:shared');
    instances.b.harness.agents[0]!.systemPrompt = 'B continuation';
    await sync('b');
    await sync('a');
    expect(instances.a.harness.agents[0]?.systemPrompt).toBe('B continuation');
    expect((await manifests.read(root)).tombstones).toEqual([]);
    const before = await readFile(join(root, 'lilka.json'), 'utf8');
    await sync('a');
    expect(await readFile(join(root, 'lilka.json'), 'utf8')).toBe(before);
    instances.a.harness.agents[0]!.systemPrompt = 'A competing edit';
    instances.b.harness.agents[0]!.systemPrompt = 'B competing edit';
    const results = await Promise.all([sync('a'), sync('b')]);
    expect(results.flatMap((result) => result.conflicts)).toHaveLength(1);
    expect(instances.a.harness.agents[0]?.systemPrompt).toBe('A competing edit');
    expect(instances.b.harness.agents[0]?.systemPrompt).toBe('B competing edit');
    const shared = await readFile(join(root, 'lilka-agents/shared/agent.md'), 'utf8');
    expect(shared.includes('A competing edit') || shared.includes('B competing edit')).toBe(true);
  } finally {
    if (previousDataRoot === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousDataRoot;
    await rm(root, { recursive: true, force: true });
    await rm(localRoot, { recursive: true, force: true });
  }
});

it('preserves a local edit when a shared deletion tombstone arrives', () => {
  const base = { kind: 'agent', id: 'shared', path: 'lilka-agents/shared/agent.md', digest: 'common', generation: 1, dbRevision: null };
  expect(reconcilePortableResource({ base, local: { ...base, digest: 'local-edit' }, filesystem: base, tombstoneGeneration: 2 })).toMatchObject({
    action: 'conflict',
    reason: 'local edit conflicts with shared deletion',
  });
  expect(reconcilePortableResource({ base, local: { ...base, digest: 'local-edit' }, filesystem: null, tombstoneGeneration: 2 }).action).toBe('conflict');
});

it('does not turn the bootstrap legacy-model sequence backfill into a competing user edit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-sharing-sequence-'));
  try {
    const fs = new PortableFilesystem();
    const manifests = new PortableManifestStore(fs);
    const projection = new PortableConfigurationProjectionService(new PortableConfigurationStore(fs));
    const service = new PortableConfigurationReconciliationService(new PortableConfigurationImportService(fs), projection, manifests, fs);
    const modelRef = 'model:00000000-0000-4000-8000-000000000001';
    const beforeRestart = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [{ ref: 'agent:shared', name: 'Shared', description: 'original', modelRef, executionSequence: [] }],
      },
    });
    await projection.project(root, beforeRestart);
    const indexed = await service.reconcile(root, beforeRestart, {
      schemaVersion: 1,
      project: { id: 'origin' },
      resources: [],
      aliases: {},
      tombstones: [],
      extensions: {},
      checkpoint: { reconciledAt: null, revision: 0 },
      migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
    });
    const remote = structuredClone(beforeRestart);
    remote.harness.agents[0]!.description = 'edited while the other app was stopped';
    await projection.project(root, remote);
    const afterRestart = structuredClone(beforeRestart);
    // This is exactly ExecutionSequenceMigrationSeed's backfill, with B's different local model ID.
    afterRestart.harness.agents[0]!.executionSequence = [{ type: 'model', id: '00000000-0000-4000-8000-000000000099', ref: modelRef }];
    expect((await service.previewSnapshot(afterRestart))[0]?.digest).toBe((await service.previewSnapshot(beforeRestart))[0]?.digest);
    const result = await service.reconcile(root, afterRestart, indexed.manifest, indexed.manifest.resources, indexed.manifest.resources);
    expect(result.conflicts).toEqual([]);
    expect(result.snapshot.harness.agents[0]?.description).toBe('edited while the other app was stopped');
    // A real fallback change remains a conflict and is never discarded by normalization.
    afterRestart.harness.agents[0]!.executionSequence!.push({
      type: 'model',
      id: '00000000-0000-4000-8000-000000000088',
      ref: 'model:00000000-0000-4000-8000-000000000088',
    });
    expect((await service.reconcile(root, afterRestart, indexed.manifest, indexed.manifest.resources, indexed.manifest.resources)).conflicts).toHaveLength(1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
