import { expect, it } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

it('projects Skills, Lilka agents and agencies into their portable namespaces', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-portable-projection-'));
  try {
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        skills: [
          {
            ref: 'skill:deploy',
            name: 'Deploy',
            description: '',
            files: [{ path: 'SKILL.md', content: '# Skill' }],
            clonedFrom: {
              sourceSkillId: '00000000-0000-4000-8000-000000000099',
              version: '2.1.0',
              clonedAt: '2026-09-19T12:00:00.000Z',
            },
          },
        ],
        agents: [
          {
            ref: 'agent:release',
            knowledgeLabRefs: ['00000000-0000-4000-8000-000000000081'],
            injectKnowledgeContext: true,
            name: 'Release',
            description: '',
            type: 'internal',
            systemPrompt: 'Ship safely',
            toolUseMode: 'progressive',
            skillUseMode: 'progressive',
            mcpUseMode: 'progressive',
            toolExecutionMode: 'sync',
            modelRef: null,
            executionSequence: [],
            toolPermissionRefs: [],
            mcpRefs: [],
            skillRefs: ['skill:deploy'],
          },
        ],
        agencies: [
          {
            ref: 'agency:release',
            name: 'Release',
            description: 'Workflow',
            outputFormat: 'md',
            entryStepRef: 'step:one',
            steps: [
              {
                ref: 'step:one',
                name: 'One',
                stepKind: 'normal',
                curationStage: 'summary',
                agentRef: 'agent:release',
                allowedNextStepRefs: [],
                maxRetries: 3,
              },
            ],
            versions: [
              {
                version: 2,
                snapshotJson: { name: 'Release v2', entryStepRef: 'step:one' },
                isCurrent: true,
              },
            ],
          },
        ],
      },
    });
    const store = new PortableConfigurationStore(new PortableFilesystem());
    await new PortableConfigurationProjectionService(store).project(root, snapshot);
    expect((await store.readSkill(root, 'deploy')).files[0].path).toBe('skill.md');
    expect((await store.readAgent(root, 'release')).systemPrompt).toBe('Ship safely');
    expect((await store.readAgent(root, 'release')).config.knowledgeLabRefs).toEqual(['00000000-0000-4000-8000-000000000081']);
    expect((await store.readAgency(root, 'release')).config.entryStepId).toBe('step:one');
    expect((await store.readAgency(root, 'release')).config.versions).toEqual(snapshot.harness.agencies[0]?.versions);
    expect((await store.readAgency(root, 'release')).config.steps[0]?.curationStage).toBe('summary');
    const imports = await new PortableConfigurationImportService(new PortableFilesystem()).inspect(root, new Set(['skill:deploy']));
    expect(imports.map((item) => item.kind).sort()).toEqual(['agency', 'agent', 'skill']);
    const fresh = new PortableConfigurationReconciliationService(
      new PortableConfigurationImportService(new PortableFilesystem()),
      new PortableConfigurationProjectionService(store),
      new PortableManifestStore(new PortableFilesystem()),
      new PortableFilesystem(),
    );
    const adopted = await fresh.reconcile(
      root,
      ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT),
      {
        schemaVersion: 1,
        project: { id: 'origin' },
        resources: [],
        aliases: {},
        tombstones: [],
        extensions: {},
        checkpoint: { reconciledAt: null, revision: 0 },
        migration: {
          source: null,
          sourceVersion: null,
          migratedAt: null,
          backupPath: null,
          incomplete: false,
        },
      },
      [],
    );
    expect(adopted.snapshot.harness.skills[0]).toMatchObject({
      name: 'Deploy',
      files: [{ path: 'SKILL.md', content: '# Skill' }],
      clonedFrom: { version: '2.1.0' },
    });
    expect(adopted.snapshot.harness.agencies[0]?.versions).toEqual(snapshot.harness.agencies[0]?.versions);
    expect(adopted.snapshot.meta.linkedAgencyRefs).toContain('agency:release');
    const importedAgent = imports.find((item) => item.kind === 'agent');
    expect(importedAgent).toMatchObject({
      trustReviewRequired: true,
      unresolvedReferences: [],
    });
    const importedAgency = imports.find((item) => item.kind === 'agency');
    expect(importedAgency).toMatchObject({
      trustReviewRequired: true,
      unresolvedReferences: ['agent:release'],
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('ignores removed guides and project instruction files during reconciliation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-removed-guides-'));
  try {
    const filesystem = new PortableFilesystem();
    await filesystem.writeTextAtomic(root, 'agents.md', 'User-owned instructions\n');
    await filesystem.writeTextAtomic(root, 'guides/runbooks/deploy.md', 'Legacy guide\n');
    const imports = new PortableConfigurationImportService(filesystem);
    expect(await imports.inspect(root)).toEqual([]);
    const projection = new PortableConfigurationProjectionService(new PortableConfigurationStore(filesystem));
    await projection.project(root, ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT));
    expect(await readFile(join(root, 'agents.md'), 'utf8')).toBe('User-owned instructions\n');
    expect(await readFile(join(root, 'guides/runbooks/deploy.md'), 'utf8')).toBe('Legacy guide\n');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('rejects unsupported agent dependencies before publishing any project files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-unsupported-dependency-'));
  try {
    const projection = new PortableConfigurationProjectionService(new PortableConfigurationStore(new PortableFilesystem()));
    for (const dependency of [{ mcpRefs: ['mcp:local-private'] }, { toolPermissionRefs: ['tool:project/custom'] }]) {
      const snapshot = ProjectSnapshotSchema.parse({
        ...EMPTY_PROJECT_SNAPSHOT,
        harness: { ...EMPTY_PROJECT_SNAPSHOT.harness, agents: [{ ref: 'agent:bound', name: 'Bound', ...dependency }] },
      });
      await expect(projection.project(root, snapshot)).rejects.toThrow('cannot preserve dependencies');
      expect(await readdir(root)).toEqual([]);
    }
    const withPlugin = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        agents: [{ ref: 'agent:bound', name: 'Bound' }],
        plugins: [
          {
            ref: 'plugin:private',
            format: 'codex',
            version: '1.0.0',
            digest: 'a'.repeat(64),
            source: { type: 'local-import' },
            bindings: [{ agentRef: 'agent:bound', componentRef: 'component:local' }],
          },
        ],
      },
    });
    await expect(projection.project(root, withPlugin)).rejects.toThrow('cannot preserve native plugin bindings');
    expect(await readdir(root)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('round-trips portable custom route definitions, leaves, key slots and ACP requirements without secrets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-portable-custom-route-'));
  try {
    const modelId = '00000000-0000-4000-8000-000000000001';
    const keyId = '00000000-0000-4000-8000-000000000002';
    const customId = '00000000-0000-4000-8000-000000000003';
    const secondKeyId = '00000000-0000-4000-8000-000000000004';
    const acpId = '00000000-0000-4000-8000-000000000005';
    const customSequence = [
      { type: 'model', id: modelId, ref: `model:${modelId}`, credentialId: keyId },
      { type: 'model', id: modelId, ref: `model:${modelId}`, credentialId: secondKeyId },
      { type: 'acp', id: acpId, ref: `acp-provider:${acpId}` },
    ];
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        providers: [
          { ref: 'provider:custom', name: 'custom-models', baseUrl: 'https://lilka.invalid/virtual/custom-models' },
          {
            ref: 'provider:concrete',
            name: 'openai',
            baseUrl: 'https://api.openai.com/v1',
            credentials: [
              { id: keyId, name: 'Work' },
              { id: secondKeyId, name: 'Personal' },
            ],
          },
          { ref: 'provider:unrelated', name: 'unrelated', baseUrl: 'https://unused.invalid' },
        ],
        models: [
          { ref: `model:${customId}`, providerRef: 'provider:custom', name: 'Custom route', executionSequence: customSequence },
          { ref: `model:${modelId}`, providerRef: 'provider:concrete', name: 'Model X' },
          { ref: 'model:unrelated', providerRef: 'provider:unrelated', name: 'Unrelated' },
        ],
        acpProviders: [{ ref: `acp-provider:${acpId}`, name: 'Explicit ACP', registryId: 'cursor' }],
        agents: [
          {
            ref: 'agent:custom-route',
            name: 'Route',
            description: '',
            type: 'internal',
            systemPrompt: '',
            toolUseMode: 'progressive',
            skillUseMode: 'progressive',
            mcpUseMode: 'progressive',
            toolExecutionMode: 'sync',
            modelRef: `model:${customId}`,
            executionSequence: [{ type: 'model', id: customId, ref: `model:${customId}` }],
            toolPermissionRefs: [],
            mcpRefs: [],
            skillRefs: [],
          },
        ],
      },
    });
    // Guard the publication boundary even when a caller supplies extra runtime fields.
    Object.assign(snapshot.harness.providers[1], { apiKey: 'synthetic-source-secret-must-not-export' });
    const store = new PortableConfigurationStore(new PortableFilesystem());
    await new PortableConfigurationProjectionService(store).project(root, snapshot);
    const document = await store.readAgent(root, 'custom-route');
    expect(document.config.executionSequence).toEqual([]); // A singleton legacy primary is canonicalized to modelRequirements.
    expect(document.config.modelDefinitions?.find((model) => model.ref === `model:${customId}`)?.executionSequence).toEqual(customSequence);
    expect(document.config.modelDefinitions?.map((model) => model.name)).toEqual(['Custom route', 'Model X']);
    expect(document.config.providerDependencies?.find((provider) => provider.name === 'openai')?.credentials).toEqual([
      { id: keyId, name: 'Work' },
      { id: secondKeyId, name: 'Personal' },
    ]);
    expect(document.config.providerDependencies?.map((provider) => provider.name)).toEqual(['custom-models', 'openai']);
    expect(document.config.acpDependencies).toEqual([{ ref: `acp-provider:${acpId}`, name: 'Explicit ACP', registryId: 'cursor' }]);
    expect(store.unresolvedReferences(document, new Set())).toEqual([`acp-provider:${acpId}`]);
    expect(JSON.stringify(document)).not.toContain('apiKey');
    expect(await readFile(join(root, 'lilka-agents/custom-route/agent.md'), 'utf8')).not.toContain('synthetic-source-secret');
    const inspected = await new PortableConfigurationImportService(new PortableFilesystem()).inspect(root, new Set());
    expect(inspected[0]?.kind).toBe('agent');
    expect(inspected[0]).toMatchObject({ unresolvedReferences: [`acp-provider:${acpId}`] });
    const reconciler = new PortableConfigurationReconciliationService(
      new PortableConfigurationImportService(new PortableFilesystem()),
      new PortableConfigurationProjectionService(store),
      new PortableManifestStore(new PortableFilesystem()),
      new PortableFilesystem(),
    );
    const adopted = await reconciler.reconcile(
      root,
      ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT),
      {
        schemaVersion: 1,
        project: { id: 'different-profile' },
        resources: [],
        aliases: {},
        tombstones: [],
        extensions: {},
        checkpoint: { reconciledAt: null, revision: 0 },
        migration: { source: null, sourceVersion: null, migratedAt: null, backupPath: null, incomplete: false },
      },
      [],
    );
    expect(adopted.conflicts).toEqual([]);
    expect(adopted.snapshot.harness.models.map((model) => model.name)).toEqual(['Custom route', 'Model X']);
    expect(adopted.snapshot.harness.models.find((model) => model.name === 'Custom route')?.executionSequence).toEqual(customSequence);
    expect(adopted.snapshot.harness.providers.find((provider) => provider.name === 'openai')?.credentials).toEqual([
      { id: keyId, name: 'Work' },
      { id: secondKeyId, name: 'Personal' },
    ]);
    expect(adopted.snapshot.harness.acpProviders).toEqual(snapshot.harness.acpProviders);
    const repeated = await reconciler.reconcile(root, adopted.snapshot, adopted.manifest, []);
    expect(repeated.conflicts).toEqual([]);
    expect(repeated.snapshot.harness.models).toHaveLength(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
