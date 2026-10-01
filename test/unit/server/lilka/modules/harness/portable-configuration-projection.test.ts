import { expect, it } from 'bun:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableManifestStore } from '@/server/lilka/harness/portable/portable-manifest.store';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationReconciliationService } from '@/server/lilka/harness/portable-resources/portable-configuration-reconciliation.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { createSystemOneGraphPreset } from '@/server/lilka/messages/domain/services/system-one-graph-preset';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

it('projects instructions, Skills, Guides, Lilka agents and agencies into their portable namespaces', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-portable-projection-'));
  try {
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        guides: [
          {
            ref: 'guide:instructions',
            name: 'agents.md',
            description: '',
            kind: 'project-instructions',
            sourceType: 'managed',
            sourcePath: null,
            content: 'Portable rules',
            loading: 'always',
            matchers: { intents: [], paths: [], tools: [] },
            isPublic: true,
            contentHash: 'a',
            version: 1,
            bindings: [],
          },
          {
            ref: 'guide:deploy',
            name: 'Deploy',
            description: '',
            kind: 'runbooks',
            sourceType: 'managed',
            sourcePath: null,
            content: '# Deploy',
            loading: 'on-match',
            matchers: { intents: ['deploy'], paths: [], tools: [] },
            isPublic: false,
            audience: 'selected-agents',
            contentHash: 'b',
            version: 1,
            bindings: [{ agentRef: 'agent:release', alwaysLoadForAgent: true }],
          },
        ],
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
            toolUseMode: 'direct',
            skillUseMode: 'direct',
            mcpUseMode: 'direct',
            toolExecutionMode: 'sync',
            modelRef: null,
            executionSequence: [],
            decisionGraph: createSystemOneGraphPreset(),
            actionSurface: { enabledProviders: ['skills'], maxActions: 8, maxSteps: 4, providerTimeoutMs: 1000 },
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
    expect(await readFile(join(root, 'agents.md'), 'utf8')).toBe('Portable rules\n');
    expect((await store.readSkill(root, 'deploy')).files[0].path).toBe('skill.md');
    expect((await store.readGuide(root, 'runbooks', 'deploy')).metadata.audience).toBe('selected-agents');
    expect((await store.readAgent(root, 'release')).systemPrompt).toBe('Ship safely');
    expect((await store.readAgent(root, 'release')).config.knowledgeLabRefs).toEqual(['00000000-0000-4000-8000-000000000081']);
    expect((await store.readAgent(root, 'release')).config.decisionGraph).toEqual(createSystemOneGraphPreset());
    expect((await store.readAgent(root, 'release')).config.actionSurface).toEqual(snapshot.harness.agents[0].actionSurface);
    expect((await store.readAgency(root, 'release')).config.entryStepId).toBe('step:one');
    expect((await store.readAgency(root, 'release')).config.versions).toEqual(snapshot.harness.agencies[0]?.versions);
    expect((await store.readAgency(root, 'release')).config.steps[0]?.curationStage).toBe('summary');
    const imports = await new PortableConfigurationImportService(new PortableFilesystem()).inspect(root, new Set(['skill:deploy']));
    expect(imports.map((item) => item.kind).sort()).toEqual(['agency', 'agent', 'guide', 'instructions', 'skill']);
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
    expect(adopted.snapshot.harness.agents[0]?.decisionGraph).toEqual(createSystemOneGraphPreset());
    expect(adopted.snapshot.harness.agents[0]?.actionSurface).toEqual(snapshot.harness.agents[0].actionSurface);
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

it('imports one-sided filesystem edits, preserves concurrent edits, and indexes real resources', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-portable-reconcile-'));
  try {
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        guides: [
          {
            ref: 'guide:instructions',
            name: 'agents.md',
            description: '',
            kind: 'project-instructions',
            sourceType: 'managed',
            sourcePath: null,
            content: 'base',
            loading: 'always',
            matchers: { intents: [], paths: [], tools: [] },
            isPublic: true,
            contentHash: 'a',
            version: 1,
            bindings: [],
          },
        ],
      },
    });
    const filesystem = new PortableFilesystem();
    const imports = new PortableConfigurationImportService(filesystem);
    const projection = new PortableConfigurationProjectionService(new PortableConfigurationStore(filesystem));
    const manifests = new PortableManifestStore(filesystem);
    const service = new PortableConfigurationReconciliationService(imports, projection, manifests, filesystem);
    await projection.project(root, snapshot);
    const empty = {
      schemaVersion: 1 as const,
      project: { id: 'project' },
      resources: [],
      aliases: {},
      migration: {
        source: null,
        sourceVersion: null,
        migratedAt: null,
        backupPath: null,
        incomplete: false,
      },
      checkpoint: { reconciledAt: null, revision: 0 },
      tombstones: [],
      extensions: { 'vendor:kept': true },
    };
    const indexed = await service.reconcile(root, snapshot, empty);
    expect(indexed.manifest.resources.map((item) => `${item.kind}:${item.id}`)).toContain('instructions:project-instructions');
    expect(indexed.manifest.extensions['vendor:kept']).toBe(true);

    await writeFile(join(root, 'agents.md'), 'filesystem edit\n');
    const imported = await service.reconcile(root, snapshot, indexed.manifest);
    expect(imported.filesystemImports).toBe(1);
    expect(imported.snapshot.harness.guides[0]?.content).toBe('filesystem edit\n');
    expect(await readFile(join(root, 'agents.md'), 'utf8')).toBe('filesystem edit\n');

    const changedLocally = structuredClone(snapshot);
    changedLocally.harness.guides[0]!.content = 'database edit';
    await writeFile(join(root, 'agents.md'), 'second filesystem edit\n');
    const conflict = await service.reconcile(root, changedLocally, indexed.manifest);
    expect(conflict.conflicts).toHaveLength(1);
    expect(await readFile(join(root, 'agents.md'), 'utf8')).toBe('second filesystem edit\n');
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
