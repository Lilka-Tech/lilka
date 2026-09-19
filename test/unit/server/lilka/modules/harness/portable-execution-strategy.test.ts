import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableManifestSchema } from '@/server/lilka/harness/portable/portable-manifest.schema';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

it.each(
  Object.values(ExecutionStrategy),
)('preserves %s and backend configuration across actual portable projection/import/reconciliation (CRP-17/28)', async (executionStrategy) => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-strategy-roundtrip-'));
  try {
    const source = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [
          {
            ref: 'agent:router',
            name: 'Router',
            description: '',
            type: 'internal',
            toolUseMode: 'direct',
            skillUseMode: 'direct',
            mcpUseMode: 'direct',
            toolExecutionMode: 'sync',
            mcpRefs: [],
            skillRefs: [],
            toolPermissionRefs: [],
            executionStrategy,
            decisionModelRef: 'decision-model:fake',
            decisionMode: 'authority',
            decisionPolicy: { thresholds: { default: 0.8 } },
          },
        ],
      },
    });
    const filesystem = new PortableFilesystem();
    const store = new PortableConfigurationStore(filesystem);
    const projection = new PortableConfigurationProjectionService(store);
    const imports = new PortableConfigurationImportService(filesystem);
    const service = new PortableConfigurationReconciliationService(imports, projection, new PortableManifestStore(filesystem), filesystem);
    await projection.project(root, source);
    const document = await store.readAgent(root, 'router');
    expect(document.config).toMatchObject({
      executionStrategy,
      decisionModelRef: 'decision-model:fake',
      decisionMode: 'authority',
      decisionPolicy: { thresholds: { default: 0.8 } },
    });
    const imported = (await imports.inspect(root)).find((value) => value.kind === 'agent');
    expect(imported).toMatchObject({ unresolvedReferences: ['decision-model:fake'], document: { config: { executionStrategy } } });

    const manifest = PortableManifestSchema.parse({
      schemaVersion: 1,
      project: { id: 'project' },
      migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
      checkpoint: { reconciledAt: null, revision: 0 },
    });
    const indexed = await service.reconcile(root, source, manifest);
    expect(indexed.snapshot.harness.agents[0].executionStrategy).toBe(executionStrategy);
    await store.writeAgent(root, { ...document, config: { ...document.config, executionStrategy: ExecutionStrategy.SYSTEM_2_FIRST, decisionMode: 'shadow' } });
    const reconciled = await service.reconcile(root, source, indexed.manifest);
    expect(reconciled.conflicts).toEqual([]);
    expect(reconciled.snapshot.harness.agents[0]).toMatchObject({
      executionStrategy: 'system_2_first',
      decisionModelRef: 'decision-model:fake',
      decisionMode: 'shadow',
      decisionPolicy: { thresholds: { default: 0.8 } },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
