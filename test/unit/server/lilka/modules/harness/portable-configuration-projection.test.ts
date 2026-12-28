import { expect, it } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableConfigurationImportService } from '@/server/lilka/harness/portable-resources/portable-configuration-import.service';
import { PortableConfigurationProjectionService } from '@/server/lilka/harness/portable-resources/portable-configuration-projection.service';
import { PortableConfigurationStore } from '@/server/lilka/harness/portable-resources/portable-configuration-store.service';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

async function listAllFiles(root: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(prefix ? join(root, prefix) : root, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await listAllFiles(root, rel)));
    else files.push(rel);
  }
  return files.sort();
}

it('projects skills, agents, and agencies into clean .agents namespaces with zero JSON or lockfiles', async () => {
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
            description: 'Safe deploy skill',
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
            description: 'Release coordinator',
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
            description: 'Workflow instructions in markdown.',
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
          },
        ],
      },
    });
    const fs = new PortableFilesystem();
    const store = new PortableConfigurationStore(fs);
    const importer = new PortableConfigurationImportService(fs);
    await new PortableConfigurationProjectionService(store, fs, importer).project(root, snapshot);

    const files = await listAllFiles(root);
    expect(files).toEqual(['agents/release/agent.md', 'lines/release/line.md', 'skills/deploy/skill.md']);
    for (const file of files) {
      expect(file).not.toMatch(/\.(?:json|ndjson|lock)$/);
      const content = await readFile(join(root, file), 'utf8');
      expect(content).not.toContain('```json');
    }

    expect((await store.readSkill(root, 'deploy')).files[0]?.path).toBe('skill.md');
    expect((await store.readAgent(root, 'release')).systemPrompt).toBe('Ship safely');
    expect((await store.readAgent(root, 'release')).config.knowledgeLabRefs).toEqual(['00000000-0000-4000-8000-000000000081']);
    expect((await store.readLine(root, 'release')).metadata.description).toBe('Workflow instructions in markdown.');
    expect((await store.readLine(root, 'release')).config.entryStepId).toBe('step:one');
    expect((await store.readLine(root, 'release')).config.steps[0]?.curationStage).toBe('summary');

    const imports = await importer.inspect(root, new Set(['skill:deploy']));
    expect(imports.map((item) => item.kind).sort()).toEqual(['agency', 'agent', 'skill']);

    const hydrated = await importer.buildSnapshotFromDisk(root, ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT));
    expect(hydrated.snapshot.harness.skills[0]).toMatchObject({
      name: 'Deploy',
      clonedFrom: { version: '2.1.0' },
    });
    expect(hydrated.snapshot.meta.linkedAgencyRefs).toContain('agency:release');
    expect(hydrated.snapshot.meta.linkedAgentRefs).toContain('agent:release');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('ignores unrelated user markdown files in .agents during inspection and projection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-unrelated-files-'));
  try {
    const filesystem = new PortableFilesystem();
    await filesystem.writeTextAtomic(root, 'agents.md', 'User-owned instructions\n');
    await filesystem.writeTextAtomic(root, 'guides/runbooks/deploy.md', 'User guide\n');
    const imports = new PortableConfigurationImportService(filesystem);
    expect(await imports.inspect(root)).toEqual([]);
    const projection = new PortableConfigurationProjectionService(new PortableConfigurationStore(filesystem), filesystem, imports);
    await projection.project(root, ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT));
    expect(await readFile(join(root, 'agents.md'), 'utf8')).toBe('User-owned instructions\n');
    expect(await readFile(join(root, 'guides/runbooks/deploy.md'), 'utf8')).toBe('User guide\n');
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
    Object.assign(snapshot.harness.providers[1], { apiKey: 'synthetic-source-secret-must-not-export' });
    const fs = new PortableFilesystem();
    const store = new PortableConfigurationStore(fs);
    const importer = new PortableConfigurationImportService(fs);
    await new PortableConfigurationProjectionService(store, fs, importer).project(root, snapshot);
    const document = await store.readAgent(root, 'route');
    expect(document.config.executionSequence).toEqual([]);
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
    expect(await readFile(join(root, 'agents/route/agent.md'), 'utf8')).not.toContain('synthetic-source-secret');
    const hydrated = await importer.buildSnapshotFromDisk(root, ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT));
    expect(hydrated.snapshot.harness.models.map((model) => model.name)).toEqual(['Custom route', 'Model X']);
    expect(hydrated.snapshot.harness.acpProviders).toEqual(snapshot.harness.acpProviders);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('preserves tool_names discovery mode across projection and disk hydration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lilka-portable-tool-names-'));
  try {
    const snapshot = ProjectSnapshotSchema.parse({
      ...EMPTY_PROJECT_SNAPSHOT,
      harness: {
        ...EMPTY_PROJECT_SNAPSHOT.harness,
        builtinToolRequirements: [{ ref: 'tool:builtin/file_read', name: 'file_read' }],
        agents: [
          {
            ref: 'agent:planner',
            name: 'Planner',
            description: 'Read-only planner',
            type: 'internal',
            systemPrompt: 'Plan carefully.',
            toolUseMode: 'tool_names',
            skillUseMode: 'progressive',
            mcpUseMode: 'progressive',
            toolExecutionMode: 'sync',
            modelRef: null,
            executionSequence: [],
            toolPermissionRefs: ['tool:builtin/file_read'],
            mcpRefs: [],
            skillRefs: [],
          },
        ],
      },
    });
    const fs = new PortableFilesystem();
    const store = new PortableConfigurationStore(fs);
    const importer = new PortableConfigurationImportService(fs);
    await new PortableConfigurationProjectionService(store, fs, importer).project(root, snapshot);

    const hydrated = await importer.buildSnapshotFromDisk(root, ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT));
    expect(hydrated.snapshot.harness.agents[0]?.toolUseMode).toBe('tool_names');
    expect(hydrated.snapshot.harness.agents[0]?.toolPermissionRefs).toEqual(['tool:builtin/file_read']);
    expect(hydrated.snapshot.harness.builtinToolRequirements).toEqual([{ ref: 'tool:builtin/file_read', name: 'file_read' }]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
