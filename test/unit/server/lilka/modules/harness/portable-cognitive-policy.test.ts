import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import {
  COGNITIVE_REF_TYPES,
  PortableCognitivePolicySchema,
  portableBackendId,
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
    meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:router'] },
    harness: {
      ...EMPTY_PROJECT_SNAPSHOT.harness,
      agents: [
        {
          ref: 'agent:router',
          name: 'Router',
          description: 'Router',
          type: 'internal',
          toolUseMode: AgentCapabilityMode.DIRECT,
          skillUseMode: AgentCapabilityMode.DIRECT,
          mcpUseMode: AgentCapabilityMode.DIRECT,
          mcpRefs: [],
          skillRefs: [],
          toolPermissionRefs: [],
          cognitivePolicy: policy,
        },
      ],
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

async function writeLegacyPortableAgent(store: PortableConfigurationStore, root: string, cognitivePolicy: typeof policy) {
  await store.writeAgent(root, {
    metadata: { id: 'router', name: 'Router', description: 'Router', 'lilka-schema': 2, enabled: true },
    systemPrompt: '',
    config: {
      backendRequirements: [],
      modelRequirements: [],
      skillRefs: [],
      mcpRefs: [],
      toolRefs: [],
      skillUseMode: AgentCapabilityMode.DIRECT,
      mcpUseMode: AgentCapabilityMode.DIRECT,
      toolUseMode: AgentCapabilityMode.DIRECT,
      toolExecutionMode: 'parallel',
      generation: {},
      executionSequence: [],
      decisionModelRef: null,
      decisionMode: 'none',
      decisionPolicy: null,
      cognitivePolicy,
    },
  });
}

test('v0 projection does not embed legacy cognitivePolicy on portable agents', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-policy-projection-v0-'));
  try {
    const f = fixture();
    const snapshot = structuredClone(f.snapshot);
    delete snapshot.harness.agents[0].cognitivePolicy;
    await f.projection.project(root, snapshot);
    const document = await f.store.readAgent(root, 'router');
    expect(document.config.cognitivePolicy).toBeUndefined();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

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
    expect(indexed.conflicts).toEqual([]);
    const edited = structuredClone(policy);
    edited.routes.tool_selection!.engines.reverse();
    edited.routes.tool_selection!.minConfidence = 0.95;
    edited.knowledge.selectionFallback = 'skip';
    await f.store.writeAgent(root, {
      ...document,
      config: { ...document.config, cognitivePolicy: edited },
    });
    const result = await f.service.reconcile(root, indexed.snapshot, indexed.manifest);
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
      expect(indexed.conflicts).toEqual([]);
      await f.store.writeAgent(root, {
        ...document,
        config: { ...document.config, cognitivePolicy: value },
      });
      const result = await f.service.reconcile(root, indexed.snapshot, indexed.manifest);
      expect(result.conflicts).toEqual([]);
      expect(result.snapshot.harness.agents[0].cognitivePolicy ?? null).toBe(value ?? null);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test('CRU-05/08 malformed engine references in an actual portable file are rejected before reconciliation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-policy-invalid-'));
  try {
    const f = fixture();
    await writeLegacyPortableAgent(f.store, root, policy);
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

test('portable cognitive engines use reference identities across routes and deny lists, never local backend IDs', () => {
  const make = (localId: string) => {
    const deniedLocal = localId === primary ? denied : '00000000-0000-4000-8000-000000000004';
    return serializeCognitivePolicy(
      CognitivePolicySchema.parse({
        version: 1,
        controller: 'generative',
        routes: {
          generation: { engines: [{ kind: 'model', id: localId }] },
          coding: { engines: [{ kind: 'acp', id: localId }] },
          tool_selection: { engines: [{ kind: 'decision', id: localId }] },
        },
        deniedEngines: [{ kind: 'model', id: deniedLocal }],
      }),
      (engine) => `${COGNITIVE_REF_TYPES[engine.kind]}:${engine.id === deniedLocal ? denied : primary}`,
    );
  };
  expect(make(primary)).toEqual(make(fallback));
  const local = resolvePortableCognitivePolicy(make(primary), (engine) => (engine.ref === `model:${denied}` ? denied : fallback));
  expect(local.routes.generation?.engines[0].id).toBe(fallback);
  expect(local.routes.coding?.engines[0].id).toBe(fallback);
  expect(local.routes.tool_selection?.engines[0].id).toBe(fallback);
  expect(local.deniedEngines[0].id).toBe(denied);
});

test('matching edits resolve a real file conflict when local policy and fallback-sequence IDs differ', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-policy-local-identities-'));
  const privateRoot = await mkdtemp(join(tmpdir(), 'lilka-policy-private-'));
  const previousDataRoot = process.env.LILKA_DATA_DIR;
  process.env.LILKA_DATA_DIR = privateRoot;
  try {
    const f = fixture();
    const make = (localId: string) => {
      const snapshot = structuredClone(f.snapshot);
      const agent = snapshot.harness.agents[0];
      agent.cognitivePolicy = structuredClone(policy);
      agent.cognitivePolicy.routes.tool_selection!.engines[0].id = localId;
      agent.executionSequence = [
        { type: 'model', id: localId, ref: `model:${primary}` },
        { type: 'acp', id: localId, ref: `acp-provider:${primary}` },
      ];
      agent.systemPrompt = 'original';
      return snapshot;
    };
    const instances = { a: make(primary), b: make(denied) };
    await new PortableManifestStore(f.filesystem).write(root, f.manifest);
    const sync = (name: 'a' | 'b') =>
      f.service.synchronize(
        root,
        `local-${name}`,
        async () => structuredClone(instances[name]),
        async (snapshot) => {
          instances[name] = snapshot;
        },
      );
    expect((await sync('a')).conflicts).toEqual([]);
    expect((await sync('b')).conflicts).toEqual([]);
    instances.a.harness.agents[0].systemPrompt = 'A edit';
    instances.b.harness.agents[0].systemPrompt = 'B edit';
    await sync('a');
    expect((await sync('b')).conflicts).toHaveLength(1);
    for (const instance of Object.values(instances)) instance.harness.agents[0].systemPrompt = 'Reviewed shared version';
    expect((await sync('a')).conflicts).toEqual([]);
    expect((await sync('b')).conflicts).toEqual([]);
    expect((await sync('a')).conflicts).toEqual([]);
    expect((await f.store.readAgent(root, 'router')).systemPrompt).toBe('Reviewed shared version');
  } finally {
    if (previousDataRoot === undefined) delete process.env.LILKA_DATA_DIR;
    else process.env.LILKA_DATA_DIR = previousDataRoot;
    await Promise.all([rm(root, { recursive: true, force: true }), rm(privateRoot, { recursive: true, force: true })]);
  }
});

test('legacy documents with local backend IDs compare canonically without rewriting the shared file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-policy-legacy-identities-'));
  try {
    const f = fixture();
    await f.projection.project(root, f.snapshot);
    const canonical = (await f.imports.inspect(root))[0];
    const document = await f.store.readAgent(root, 'router');
    document.config.cognitivePolicy!.routes.tool_selection!.engines[0].id = denied;
    await f.store.writeAgent(root, document);
    const path = join(root, 'lilka-agents/router/agent.md');
    const previousBytes = await readFile(path, 'utf8');
    expect((await f.imports.inspect(root))[0].digest).toBe(canonical.digest);
    expect(await readFile(path, 'utf8')).toBe(previousBytes);
    const ref = 'model:semantic%2Fmodel';
    expect(portableBackendId(ref)).toBe(portableBackendId(ref));
    expect(portableBackendId(ref)).not.toBe(portableBackendId('model:other'));
    expect(
      PortableCognitivePolicySchema.safeParse(
        serializeCognitivePolicy(
          CognitivePolicySchema.parse({
            version: 1,
            controller: 'generative',
            routes: { generation: { engines: [{ kind: 'model', id: primary }] } },
          }),
          () => ref,
        ),
      ).success,
    ).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
