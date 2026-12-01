import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { dispatchMarketInstall, type MarketInstallDispatch } from '@/client/lilka/features/console/views/MarketView/marketInstall.handler';
import type { MarketItem } from '@/client/lilka/features/console/views/MarketView/types';
import { HookRuntimeCoordinator } from '@/server/lilka/hooks/application/runtime/hook-runtime-coordinator';
import { HooksModule } from '@/server/lilka/hooks/hooks.module';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { parseHookYaml } from '@/server/shared/dotagents';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createTestApp } from '../setup';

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

describe('DotAgents hook package install', () => {
  let app: any;
  let sandbox: string;
  let projectId: string;
  let hooks: HookConfigurationService;

  beforeAll(async () => {
    ({ app } = await createTestApp([HooksModule, ProjectsModule]));
    sandbox = await mkdtemp(join(tmpdir(), 'lilka-hook-package-'));
    await mkdir(join(sandbox, '.agents'), { recursive: true });
    const project = await app.get(DataSource).getRepository(ProjectEntity).save({
      name: 'Hook package project',
      ownerId: actorId,
      localFolderPath: sandbox,
      visibility: ProjectVisibility.PRIVATE,
    });
    projectId = project.id;
    hooks = app.get(HookConfigurationService);
  });

  afterAll(async () => {
    await app?.close();
    await rm(sandbox, { recursive: true, force: true });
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

    expect(await readFile(join(sandbox, '.agents', 'hooks', 'audit.yaml'), 'utf8')).toBe(sequentialYaml);
    expect(await readFile(join(sandbox, '.agents', 'hooks', 'single.yaml'), 'utf8')).toBe(singleYaml);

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
        const result = Bun.spawnSync(config.argv, { cwd: sandbox, stdout: 'pipe', stderr: 'pipe' });
        stdout.set(action.id, result.stdout.toString());
        if (!action.parallel) await gate;
        completed.push(action.id);
        return { effects: [{ type: 'tool.output.patch', patch: [{ op: 'replace', path: '/installed', value: true }] }] };
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(started).toHaveLength(2);
    release();
    const result = await execution;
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
