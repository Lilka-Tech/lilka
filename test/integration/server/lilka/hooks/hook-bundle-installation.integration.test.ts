import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { dispatchMarketInstall, type MarketInstallDispatch } from '@/client/lilka/features/console/views/MarketView/marketInstall.handler';
import type { MarketItem } from '@/client/lilka/features/console/views/MarketView/types';
import { HookRuntimeCoordinator } from '@/server/lilka/hooks/application/runtime/hook-runtime-coordinator';
import { HookBundleInstallationService } from '@/server/lilka/hooks/application/services/hook-bundle-installation.service';
import { HookDotAgentsService } from '@/server/lilka/hooks/application/services/hook-dotagents.service';
import { HookDefinitionEntity } from '@/server/lilka/hooks/domain/entities/hook-definition.entity';
import { HooksModule } from '@/server/lilka/hooks/hooks.module';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { parseHookBindingsYaml, parseHookLockfileYaml } from '@/server/shared/dotagents';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createHooksHarness, type HooksHarness } from '../../../../harnesses/hooks.harness';
import { createTempWorkspace, type TempWorkspace } from '../../../../harnesses/temp-workspace';
import { createTestApp } from '../setup';

const hookYaml = (name: string) => `schema: 1
name: ${name}
event: tool_calling_after
scope: project
steps:
  - name: audit
    action:
      kind: command
      argv: ['true']
      cwd: project
      timeout_ms: 1000
      output_limit: 1000
`;

describe('HookBundleInstallationService', () => {
  const manifest = (version = '1.2.0') => ({
    schema: 1 as const,
    name: 'claude-bundle',
    version,
    description: 'Claude Code hooks',
    dialect: 'claude-code' as const,
    capabilities: [],
    hooks: [{ name: 'audit', file: 'hooks/audit.yaml' }],
    files: [],
    tags: [],
  });

  let harness: HooksHarness;
  let projectWorkspace: TempWorkspace;
  let projectId: string;
  let agentId: string;
  let installer: HookBundleInstallationService;
  const agentName = 'Bundle agent';
  const hooksRoot = () => join(projectWorkspace.root, '.agents', 'hooks');

  beforeAll(async () => {
    harness = await createHooksHarness({ prefix: 'lilka-hook-install-' });
    projectWorkspace = createTempWorkspace('lilka-hook-install-project-');
    const project = await harness.seedProject({ name: 'Install project', localFolderPath: projectWorkspace.root });
    projectId = project.id;
    const agent = await harness.seedAgent({ name: agentName, scopeProjectId: projectId });
    agentId = agent.id;
    installer = new HookBundleInstallationService(harness.dataSource, new HookDotAgentsService(harness.dataSource));
  });

  afterAll(async () => {
    await harness.close();
    projectWorkspace.cleanup();
  });

  it('writes the bundle, locks it, binds it to an agent and materializes its hooks', async () => {
    const result = await installer.install({ projectId, manifest: manifest(), files: { 'hooks/audit.yaml': hookYaml('audit') }, agentName });

    expect(result.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(result.path).toBe(join('packages', 'claude-bundle', '1.2.0'));
    expect(await readFile(join(hooksRoot(), 'packages', 'claude-bundle', '1.2.0', 'bundle.yaml'), 'utf8')).toContain('name: claude-bundle');
    expect(await readFile(join(hooksRoot(), 'packages', 'claude-bundle', '1.2.0', 'hooks', 'audit.yaml'), 'utf8')).toContain('name: audit');

    const lockfile = parseHookLockfileYaml(await readFile(join(hooksRoot(), 'hooks.lock.yaml'), 'utf8'));
    expect(lockfile.packages).toMatchObject([{ name: 'claude-bundle', version: '1.2.0', digest: result.digest, path: result.path }]);

    const bindings = parseHookBindingsYaml(await readFile(join(hooksRoot(), 'bindings.yaml'), 'utf8'));
    expect(bindings.agents?.[agentName]).toMatchObject({ bundles: [{ name: 'claude-bundle', version: '1.2.0' }], resolution: 'compose' });

    const rows = await harness.dataSource.getRepository(HookDefinitionEntity).find({ where: { ownerType: 'agent', ownerId: agentId } });
    expect(rows).toHaveLength(1);
  });

  it('replaces the locked version when installing an upgrade', async () => {
    await installer.install({ projectId, manifest: manifest('2.0.0'), files: { 'hooks/audit.yaml': hookYaml('audit-v2') }, agentName });

    const lockfile = parseHookLockfileYaml(await readFile(join(hooksRoot(), 'hooks.lock.yaml'), 'utf8'));
    expect(lockfile.packages.map((entry) => entry.version)).toEqual(['2.0.0']);
    const bindings = parseHookBindingsYaml(await readFile(join(hooksRoot(), 'bindings.yaml'), 'utf8'));
    expect(bindings.agents?.[agentName].bundles).toEqual([{ name: 'claude-bundle', version: '2.0.0' }]);
  });

  it('rejects a manifest whose hook file is missing', async () => {
    await expect(installer.install({ projectId, manifest: manifest('3.0.0'), files: {}, agentName })).rejects.toThrow('HOOK_BUNDLE_FILE_NOT_FOUND');
  });
});

describe('Hook bundle import', () => {
  const DIGEST = `sha256:${'0'.repeat(64)}`;

  const bundleYaml = (name: string) => `schema: 1
name: ${name}
version: 1.0.0
dialect: claude-code
hooks:
  - name: audit
    file: hooks/audit.yaml
`;

  async function writeBundle(workspaceRoot: string, name: string): Promise<void> {
    const root = join(workspaceRoot, '.agents', 'hooks', 'packages', name, '1.0.0');
    await mkdir(join(root, 'hooks'), { recursive: true });
    await writeFile(join(root, 'bundle.yaml'), bundleYaml(name));
    await writeFile(join(root, 'hooks', 'audit.yaml'), hookYaml(`${name}-audit`));
  }

  let harness: HooksHarness;
  let projectWorkspace: TempWorkspace;
  let projectId: string;
  let service: HookDotAgentsService;
  const userId = randomUUID();
  const composedAgentId = randomUUID();
  const overridingAgentId = randomUUID();

  beforeAll(async () => {
    harness = await createHooksHarness({ prefix: 'lilka-hook-bundle-' });
    projectWorkspace = createTempWorkspace('lilka-hook-bundle-project-');
    const project = await harness.seedProject({ name: 'Bundle project', ownerId: userId, localFolderPath: projectWorkspace.root });
    projectId = project.id;
    await harness.seedAgent({ id: composedAgentId as never, name: 'Composed agent', scopeProjectId: projectId });
    await harness.seedAgent({ id: overridingAgentId as never, name: 'Overriding agent', scopeProjectId: projectId });

    await writeBundle(projectWorkspace.root, 'project-bundle');
    await writeBundle(projectWorkspace.root, 'agent-bundle');
    await writeFile(
      join(projectWorkspace.root, '.agents', 'hooks', 'hooks.lock.yaml'),
      `schema: 1
packages:
  - name: project-bundle
    version: 1.0.0
    digest: ${DIGEST}
    path: packages/project-bundle/1.0.0
  - name: agent-bundle
    version: 1.0.0
    digest: ${DIGEST}
    path: packages/agent-bundle/1.0.0
`,
    );
    await writeFile(
      join(projectWorkspace.root, '.agents', 'hooks', 'bindings.yaml'),
      `schema: 1
project:
  bundles:
    - name: project-bundle
agents:
  Composed agent:
    bundles:
      - name: agent-bundle
    resolution: compose
  Overriding agent:
    bundles:
      - name: agent-bundle
    resolution: override
`,
    );
    service = new HookDotAgentsService(harness.dataSource);
  });

  afterAll(async () => {
    await harness.close();
    projectWorkspace.cleanup();
  });

  const sourcesByOwner = async () => {
    const rows = await harness.dataSource.getRepository(HookDefinitionEntity).find({ where: { ownerType: 'agent' }, relations: { actions: true } });
    return Object.fromEntries(
      [composedAgentId, overridingAgentId].map((owner) => [
        owner,
        rows
          .filter((row) => row.ownerId === owner)
          .map((row) => row.migrationSource?.id)
          .sort(),
      ]),
    );
  };

  it('materializes bundles per agent, inheriting the project scope unless the agent overrides', async () => {
    const result = await service.importAll(projectId, { userOwnerId: userId });

    expect(result.diagnostics).toEqual([]);
    expect(await sourcesByOwner()).toEqual({
      [composedAgentId]: ['agent-bundle/audit', 'project-bundle/audit'],
      [overridingAgentId]: ['agent-bundle/audit'],
    });
  });

  it('is idempotent across boots', async () => {
    await service.importAll(projectId, { userOwnerId: userId });
    const before = await harness.dataSource.getRepository(HookDefinitionEntity).count();
    await service.importAll(projectId, { userOwnerId: userId });
    expect(await harness.dataSource.getRepository(HookDefinitionEntity).count()).toBe(before);
    expect(await sourcesByOwner()).toEqual({
      [composedAgentId]: ['agent-bundle/audit', 'project-bundle/audit'],
      [overridingAgentId]: ['agent-bundle/audit'],
    });
  });

  it('installs the SQLite defaults into .agents once, then leaves YAML authoritative', async () => {
    const installWorkspace = createTempWorkspace('lilka-hook-install-export-');
    try {
      const installProject = await harness.seedProject({ name: 'Install project', ownerId: userId, localFolderPath: installWorkspace.root });
      await service.importPortable({ projectId: installProject.id, name: 'legacy.yaml', yaml: hookYaml('legacy-hook'), userOwnerId: userId });

      expect(await service.exportIfUninitialized(installProject.id)).toEqual({ exported: 1 });
      expect(await readFile(join(installWorkspace.root, '.agents', 'hooks', 'legacy.yaml'), 'utf8')).toContain('event: tool_calling_after');
      // The directory now exists: later boots never resurrect a deleted file.
      expect(await service.exportIfUninitialized(installProject.id)).toBeNull();

      const before = await harness.dataSource.getRepository(HookDefinitionEntity).count();
      const imported = await service.importAll(installProject.id, { userOwnerId: userId });
      expect(imported.diagnostics).toEqual([]);
      expect(await harness.dataSource.getRepository(HookDefinitionEntity).count()).toBe(before);
    } finally {
      installWorkspace.cleanup();
    }
  });

  it('reports a bundle that is bound but not installed', async () => {
    await writeFile(
      join(projectWorkspace.root, '.agents', 'hooks', 'bindings.yaml'),
      `schema: 1
agents:
  Composed agent:
    bundles:
      - name: missing-bundle
`,
    );

    const result = await service.importAll(projectId, { userOwnerId: userId });

    expect(result.diagnostics).toContainEqual({ name: 'missing-bundle', error: 'HOOK_BUNDLE_NOT_INSTALLED' });
  });
});

describe('DotAgents hook package install', () => {
  const actorId = '00000000-0000-4000-8000-0000000000aa';

  const sequentialYaml = `schema: 1
name: audit
event: tool_calling_after
steps:
  - name: first
    action:
      kind: command
      argv: ["echo", "first"]
      cwd: project
      timeout_ms: 30000
      output_limit: 1000
  - name: mirror
    parallel: true
    action:
      kind: command
      argv: ["echo", "mirror"]
      cwd: project
      timeout_ms: 30000
      output_limit: 1000
  - name: last
    action:
      kind: command
      argv: ["echo", "last"]
      cwd: project
      timeout_ms: 30000
      output_limit: 1000
`;

  const singleYaml = `schema: 1
name: single
event: session_start
steps:
  - name: notify
    action:
      kind: command
      argv: ["echo", "session"]
      cwd: project
      timeout_ms: 30000
      output_limit: 1000
`;

  let app: any;
  let sandboxWorkspace: TempWorkspace;
  let projectId: string;
  let hooks: HookConfigurationService;

  beforeAll(async () => {
    ({ app } = await createTestApp([HooksModule, ProjectsModule]));
    sandboxWorkspace = createTempWorkspace('lilka-hook-package-');
    await mkdir(join(sandboxWorkspace.root, '.agents'), { recursive: true });
    const project = await app.get(DataSource).getRepository(ProjectEntity).save({
      name: 'Hook package project',
      ownerId: actorId,
      localFolderPath: sandboxWorkspace.root,
      visibility: ProjectVisibility.PRIVATE,
    });
    projectId = project.id;
    hooks = app.get(HookConfigurationService);
  });

  afterAll(async () => {
    await app?.close();
    sandboxWorkspace?.cleanup();
  });

  it('installs a marketplace hook package and executes its sequential/parallel steps', async () => {
    const packageJson = {
      name: 'shared-hook-pack',
      hooks: [
        { name: 'audit', yaml: sequentialYaml },
        { name: 'single', yaml: singleYaml },
      ],
    };
    const item = {
      id: 'listing-hook-1',
      sellerId: null,
      sellerName: null,
      sellerAvatarUrl: null,
      type: 'hook',
      title: 'Shared hook package',
      description: 'Audit hook',
      tags: [],
      price: 0,
      currency: 'USD',
      status: 'published',
      downloadCount: 0,
      createdAt: new Date().toISOString(),
      publishedAt: new Date().toISOString(),
      marketplaceCatalogId: 'catalog-hook-1',
      marketplaceCatalogVersion: '1.0.0',
    } as MarketItem;
    const stubs = {
      saveAppearanceTheme: async () => ({ id: 'x' }),
      saveAppearanceIcon: async () => ({ id: 'x' }),
      saveRemoteSkill: async () => ({}),
      importPackage: async () => ({}),
      installCatalogSkill: async () => ({ success: true, skillId: 'x' }),
      saveTool: async () => ({}),
      savePack: async () => ({}),
    };
    const dispatch: MarketInstallDispatch = {
      ...stubs,
      projectId,
      downloadPackage: async ({ id, version }) => {
        expect(id).toBe('catalog-hook-1');
        expect(version).toBe('1.0.0');
        return { packageJson, entry: { digest: 'sha256:hook-package' } };
      },
      installDotAgentsHook: (input) => hooks.writeDotAgentsHook(actorId, input.projectId, input.name, input.yaml),
    };

    await dispatchMarketInstall(item, dispatch);

    expect(await readFile(join(sandboxWorkspace.root, '.agents', 'hooks', 'audit.yaml'), 'utf8')).toBe(sequentialYaml);
    expect(await readFile(join(sandboxWorkspace.root, '.agents', 'hooks', 'single.yaml'), 'utf8')).toBe(singleYaml);

    const files = await hooks.listDotAgentsFiles(actorId, projectId);
    expect(files.files.map((file: { name: string }) => file.name).sort()).toEqual(['audit.yaml', 'single.yaml']);

    const definitions = await hooks.list(actorId, { type: 'project', id: projectId });
    const audit = definitions.find((definition: { event: string }) => definition.event === 'tool_calling_after');
    expect(audit).toBeDefined();
    expect(audit!.actions.map((action: { parallel: boolean }) => action.parallel)).toEqual([false, true, false]);
    expect(audit!.actions.map((action: { kind: string }) => action.kind)).toEqual(['command', 'command', 'command']);
    expect(definitions.some((definition: { event: string }) => definition.event === 'session_start')).toBe(true);

    // Execute the installed definition through the real hook runtime coordinator.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started: string[] = [];
    const completed: string[] = [];
    const stdout = new Map<string, string>();
    const events: any[] = [];
    const execution = new HookRuntimeCoordinator().execute({
      plan: {
        event: audit!.event as never,
        revision: 'installed-package',
        definitions: [
          {
            id: audit!.id,
            actions: audit!.actions.map(
              (action: { id: string; parallel: boolean; enabled: boolean; order: number; condition: unknown; config: any; failurePolicy: unknown }) => ({
                id: action.id,
                applicable: action.enabled,
                parallel: action.parallel,
                expression: 'always',
                config: action.config,
                failurePolicy: action.failurePolicy,
              }),
            ),
          },
        ],
      },
      state: {},
      onEvent: (event) => {
        events.push(event);
      },
      executeAction: async (action) => {
        started.push(action.id);
        if (action.parallel) await gate;
        const config = action.config as { kind: string; argv: string[] };
        const result = Bun.spawnSync(config.argv, { cwd: sandboxWorkspace.root, stdout: 'pipe', stderr: 'pipe' });
        stdout.set(action.id, result.stdout.toString());
        if (!action.parallel) await gate;
        completed.push(action.id);
        return { effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/installed', value: true }] }] };
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(started).toHaveLength(2);
    release();
    await execution;
    expect(completed).toHaveLength(3);
    expect(stdout.size).toBe(3);
    expect([...stdout.values()].sort()).toEqual(['first\n', 'last\n', 'mirror\n']);
    const completedEvents = events.filter((event) => event.status === 'completed');
    expect(completedEvents).toHaveLength(3);
    expect(completedEvents.every((event) => event.effectTypes.includes('tool.output.patch'))).toBe(true);
  });

  it('imports an edited hook file idempotently', async () => {
    const first = await hooks.importDotAgentsHooks(actorId, projectId);
    expect(first.imported).toBe(2);
    const second = await hooks.importDotAgentsHooks(actorId, projectId);
    expect(second.imported).toBe(2);
    expect(second.created).toBe(0);
    const definitions = await hooks.list(actorId, { type: 'project', id: projectId });
    expect(definitions).toHaveLength(2);
  });
});
