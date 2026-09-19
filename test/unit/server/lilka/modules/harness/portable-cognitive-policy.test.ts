import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableManifestSchema } from '@/server/lilka/harness/portable/portable-manifest.schema';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import {
  COGNITIVE_REF_TYPES,
  PortableCognitivePolicySchema,
  resolvePortableCognitivePolicy,
  serializeCognitivePolicy,
} from '@/server/shared/portable/cognitive-policy.schema';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

const primary = '00000000-0000-4000-8000-000000000001';
const fallback = '00000000-0000-4000-8000-000000000002';
const denied = '00000000-0000-4000-8000-000000000003';
const policy = serializeCognitivePolicy(
  CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    routes: {
      tool_selection: {
        engines: [
          { kind: 'decision', id: primary },
          { kind: 'decision', id: fallback },
        ],
        fallbackOn: ['error'],
        minConfidence: 0.8,
      },
    },
    deniedEngines: [{ kind: 'model', id: denied }],
  }),
  (engine) => `${COGNITIVE_REF_TYPES[engine.kind]}:${engine.id}`,
);

function fixture() {
  const snapshot = ProjectSnapshotSchema.parse({
    ...EMPTY_PROJECT_SNAPSHOT,
    harness: {
      ...EMPTY_PROJECT_SNAPSHOT.harness,
      agents: [{ ref: 'agent:router', name: 'Router', cognitivePolicy: policy }],
    },
  });
  const filesystem = new PortableFilesystem();
  const store = new PortableConfigurationStore(filesystem);
  const projection = new PortableConfigurationProjectionService(store);
  const imports = new PortableConfigurationImportService(filesystem);
  const service = new PortableConfigurationReconciliationService(imports, projection, new PortableManifestStore(filesystem), filesystem);
  const manifest = PortableManifestSchema.parse({
    schemaVersion: 1,
    project: { id: 'project' },
    migration: {
      source: null,
      sourceVersion: null,
      migratedAt: null,
      backupPath: null,
      incomplete: false,
    },
    checkpoint: { reconciledAt: null, revision: 0 },
  });
  return {
    snapshot,
    filesystem,
    store,
    projection,
    imports,
    service,
    manifest,
  };
}

test('CRU-08 filesystem round-trip preserves distinct cognitive engines, rejects unresolved refs, and reconciles edits', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-policy-roundtrip-'));
  try {
    const f = fixture();
    await f.projection.project(root, f.snapshot);
    const document = await f.store.readAgent(root, 'router');
    expect(document.config.cognitivePolicy).toEqual(policy);
    expect(f.store.unresolvedReferences(document, new Set())).toEqual([`decision-model:${primary}`, `decision-model:${fallback}`, `model:${denied}`]);
    const unresolved = (await f.imports.inspect(root)).find((item) => item.kind === 'agent');
    expect(unresolved?.kind === 'agent' ? unresolved.unresolvedReferences : []).toEqual([
      `decision-model:${primary}`,
      `decision-model:${fallback}`,
      `model:${denied}`,
    ]);
    const installed = new Set([`decision-model:${primary}`, `decision-model:${fallback}`, `model:${denied}`]);
    expect(f.store.unresolvedReferences(document, installed)).toEqual([]);
    const resolved = (await f.imports.inspect(root, installed)).find((item) => item.kind === 'agent');
    expect(resolved?.kind === 'agent' ? resolved.unresolvedReferences : undefined).toEqual([]);
    const indexed = await f.service.reconcile(root, f.snapshot, f.manifest);
    const edited = structuredClone(policy);
    edited.routes.tool_selection!.engines.reverse();
    edited.routes.tool_selection!.minConfidence = 0.95;
    edited.knowledge.selectionFallback = 'skip';
    await f.store.writeAgent(root, {
      ...document,
      config: { ...document.config, cognitivePolicy: edited },
    });
    const result = await f.service.reconcile(root, f.snapshot, indexed.manifest);
    expect(result.conflicts).toEqual([]);
    expect(result.snapshot.harness.agents[0].cognitivePolicy).toEqual(edited);
    expect(result.snapshot.harness.agents[0].ref).toBe('agent:router');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const value of [null, undefined]) {
  test(`CRU-01/08 removing the portable policy (${String(value)}) restores legacy interpretation`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-policy-legacy-'));
    try {
      const f = fixture();
      await f.projection.project(root, f.snapshot);
      const document = await f.store.readAgent(root, 'router');
      const indexed = await f.service.reconcile(root, f.snapshot, f.manifest);
      await f.store.writeAgent(root, {
        ...document,
        config: { ...document.config, cognitivePolicy: value },
      });
      const result = await f.service.reconcile(root, f.snapshot, indexed.manifest);
      expect(result.conflicts).toEqual([]);
      expect(result.snapshot.harness.agents[0].cognitivePolicy).toBe(value);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test('CRU-05/08 malformed engine references in an actual portable file are rejected before reconciliation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-policy-invalid-'));
  try {
    const f = fixture();
    await f.projection.project(root, f.snapshot);
    const path = 'lilka-agents/router/agent.md';
    const content = await f.filesystem.readText(root, path);
    await f.filesystem.writeTextAtomic(root, path, content.replaceAll(`decision-model:${primary}`, `model:${primary}`));
    await expect(f.imports.inspect(root)).rejects.toThrow('Invalid decision engine reference');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('CRU-08 transport rejects credential fields and distinct source identities collapsed to one ref', () => {
  const withCredentials = structuredClone(policy) as any;
  withCredentials.routes.tool_selection.engines[0].apiKey = 'not-portable';
  expect(PortableCognitivePolicySchema.safeParse(withCredentials).success).toBe(false);
  const collapsed = structuredClone(policy);
  collapsed.routes.tool_selection!.engines[1].ref = collapsed.routes.tool_selection!.engines[0].ref;
  expect(PortableCognitivePolicySchema.safeParse(collapsed).success).toBe(false);
  const snapshot = fixture().snapshot as any;
  snapshot.harness.decisionModels = [
    {
      ref: `decision-model:${primary}`,
      name: 'Decision',
      backendKind: 'fake',
      externalModelId: 'fixture',
      config: { secret: 'not-portable' },
    },
  ];
  expect(ProjectSnapshotSchema.safeParse(snapshot).success).toBe(false);
});

test('CRU-08 explicit import cannot collapse distinct engine refs across different routes', () => {
  const source = serializeCognitivePolicy(
    CognitivePolicySchema.parse({
      version: 1,
      controller: 'generative',
      routes: {
        generation: { engines: [{ kind: 'model', id: primary }] },
        coding: { engines: [{ kind: 'model', id: fallback }] },
      },
    }),
    (engine) => `model:${engine.id}`,
  );
  expect(() => resolvePortableCognitivePolicy(source, () => denied)).toThrow('cannot share a local identity');
});
