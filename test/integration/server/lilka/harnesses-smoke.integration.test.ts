import { afterEach, describe, expect, it, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import type { DataSource } from 'typeorm';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { createHistoryHarness } from '../../../harnesses/history.harness';
import { createHooksHarness } from '../../../harnesses/hooks.harness';
import { createLilkaAppHarness, createLilkaDbHarness } from '../../../harnesses/lilka-server.harness';
import { hasPostgresDatabase, requireOrSkipPostgresDescribe, requireOrSkipPostgresTest, resetPostgresTables } from '../../../harnesses/postgres.harness';
import { createTempWorkspace, createTempWorkspaceRegistry, DOTAGENTS_SUBDIRECTORIES } from '../../../harnesses/temp-workspace';

describe('Server and integration test harnesses smoke suite', () => {
  const registry = createTempWorkspaceRegistry();

  afterEach(async () => {
    await registry.cleanupAll();
  });

  it('creates isolated temp workspaces with .agents layout, git init, disposers, and registry cleanup', async () => {
    const workspace = registry.create('lilka-smoke-ws', { dotAgents: true, git: true });
    expect(existsSync(workspace.root)).toBe(true);
    expect(workspace.root).toBe(realpathSync(workspace.root));

    for (const subdir of DOTAGENTS_SUBDIRECTORIES) {
      expect(existsSync(workspace.path('.agents', subdir))).toBe(true);
    }

    const headCommit = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: workspace.root, encoding: 'utf8' }).trim();
    expect(headCommit).toMatch(/^[0-9a-f]{40}$/);

    const filePath = workspace.writeFile('nested/hello.txt', 'hello harness');
    expect(filePath).toBe(workspace.path('nested', 'hello.txt'));
    expect(workspace.readFile('nested/hello.txt')).toBe('hello harness');
    expect(workspace.exists('nested/hello.txt')).toBe(true);

    const disposable = createTempWorkspace('lilka-smoke-dispose');
    const disposableRoot = disposable.root;
    expect(existsSync(disposableRoot)).toBe(true);
    disposable[Symbol.dispose]();
    expect(existsSync(disposableRoot)).toBe(false);

    const asyncDisposable = createTempWorkspace('lilka-smoke-async-dispose');
    const asyncDisposableRoot = asyncDisposable.root;
    await asyncDisposable[Symbol.asyncDispose]();
    expect(existsSync(asyncDisposableRoot)).toBe(false);

    const trackedRoot = workspace.root;
    expect(registry.size).toBe(1);
    await registry.cleanupAll();
    expect(registry.size).toBe(0);
    expect(existsSync(trackedRoot)).toBe(false);
  });

  it('provisions, resets, and cleans up in-memory and file-backed Lilka SQLite DB harnesses', async () => {
    const memDb = await createLilkaDbHarness();
    try {
      const repo = memDb.dataSource.getRepository(ProjectEntity);
      await repo.save(repo.create({ name: 'In-Memory Project' }));
      expect(await repo.count()).toBe(1);

      await memDb.reset();
      expect(await repo.count()).toBe(0);
    } finally {
      await memDb.close();
    }
    expect(memDb.dataSource.isInitialized).toBe(false);

    const fileDb = await createLilkaDbHarness({ fileBacked: true, prefix: 'lilka-smoke-file-db' });
    const fileRoot = fileDb.workspace!.root;
    try {
      expect(existsSync(fileDb.databasePath)).toBe(true);
      const repo = fileDb.dataSource.getRepository(ProjectEntity);
      await repo.save(repo.create({ name: 'File-Backed Project' }));
      expect(await repo.count()).toBe(1);
      await fileDb.reset();
      expect(await repo.count()).toBe(0);
    } finally {
      await fileDb.close();
    }
    expect(existsSync(fileRoot)).toBe(false);
  });

  it('boots real AppModule over HTTP with tRPC client, domain seeders, model fixture, resetDatabase, and leak-free teardown', async () => {
    const envKeys = [
      'LILKA_DATA_DIR',
      'LILKA_DATABASE_PATH',
      'LILKA_AGENTS_HOME',
      'LILKA_MEMORY_USER_ROOT',
      'LILKA_MEMORY_PROJECT_ROOT',
      'LILKA_LOG_LEVEL',
      'LILKA_COMPACT_LOGS',
    ] as const;
    const savedEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

    const harness = await createLilkaAppHarness({
      skipSeeds: true,
      withModelFixture: true,
      prefix: 'lilka-smoke-app',
    });
    const workspaceRoot = harness.workspace.root;

    try {
      // 1. Real /health endpoint returns 200
      const healthRes = await fetch(`${harness.baseUrl}/health`);
      expect(healthRes.status).toBe(200);
      const healthBody = (await healthRes.json()) as { product: string; database: string };
      expect(healthBody.product).toBe('lilka');
      expect(healthBody.database).toBe('ready');

      // 2. Real tRPC queries succeed over HTTP
      const settings = await harness.trpcClient.userSettingsRouter.queryUserSettings.query();
      expect(settings.id).toBeTruthy();

      const initialProjects = await harness.trpcClient.projectRouter.queryProjects.query();
      expect(Array.isArray(initialProjects)).toBe(true);

      // 3. Domain seed helpers persist real entities visible over tRPC
      const { provider, model } = await harness.seedProviderAndModel();
      expect(provider.baseUrl).toBe(harness.modelFixture.baseUrl);
      expect(model.name).toBeTruthy();

      const project = await harness.seedProject({ name: 'Smoke Seeded Project' });
      const agent = await harness.seedAgent({
        name: 'Smoke Seeded Agent',
        modelId: model.id,
        scopeProjectId: project.id,
      });
      expect(String(agent.scopeProjectId)).toBe(project.id);

      const seededProjects = await harness.trpcClient.projectRouter.queryProjects.query();
      expect(seededProjects.some((item) => item.id === project.id && item.name === 'Smoke Seeded Project')).toBe(true);

      // 4. Loopback modelFixture serves a real OpenAI chat completion
      const completionRes = await fetch(`${harness.modelFixture.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${harness.modelFixture.apiKey}`,
        },
        body: JSON.stringify({
          model: 'fixture-model',
          messages: [{ role: 'user', content: 'ping' }],
          stream: false,
        }),
      });
      expect(completionRes.status).toBe(200);
      const completionBody = (await completionRes.json()) as {
        choices: Array<{ message: { content: string } }>;
      };
      expect(completionBody.choices[0]?.message.content).toBe('fixture-ok');
      harness.modelFixture.assertComplete();

      // 5. resetDatabase clears all seeded tables cleanly
      await harness.resetDatabase();
      const projectsAfterReset = await harness.trpcClient.projectRouter.queryProjects.query();
      expect(projectsAfterReset).toEqual([]);
    } finally {
      await harness.close();
    }

    // 6. Teardown leaves zero leaked temp directories and restores process.env
    expect(existsSync(workspaceRoot)).toBe(false);
    for (const key of envKeys) {
      expect(process.env[key]).toBe(savedEnv[key]);
    }
  }, 60_000);

  it('bootstraps history harness with SQLite, private storage, HistoryService, HistoryDeletionService, reset, and cleanup', async () => {
    const priorDataDir = process.env.LILKA_DATA_DIR;
    const harness = await createHistoryHarness({ prefix: 'lilka-smoke-history' });
    const workspaceRoot = harness.workspace.root;

    try {
      await harness.seedSetting();
      const source = await harness.seedSource({
        artifactContent: { events: [{ text: 'private-history-smoke' }] },
      });

      const stored = await harness.privateStorage.read<{ events: Array<{ text: string }> }>(harness.getPrincipal(), source.textPath);
      expect(stored.events[0]?.text).toBe('private-history-smoke');
      expect(await harness.historyService.principal()).toBe(harness.getPrincipal());

      const deletion = await harness.deletionService.request([source.id]);
      expect(deletion.sourceIds).toEqual([source.id]);
      expect(await harness.dataSource.getRepository(HistoryDeletionEntity).count()).toBe(1);

      await harness.reset();
      expect(await harness.dataSource.getRepository(HistorySourceEntity).count()).toBe(0);
      expect(await harness.dataSource.getRepository(HistoryDeletionEntity).count()).toBe(0);
    } finally {
      await harness.close();
    }

    expect(existsSync(workspaceRoot)).toBe(false);
    expect(process.env.LILKA_DATA_DIR).toBe(priorDataDir);
  });

  it('bootstraps hooks harness with .agents/hooks, .agents/skills, RegisteredSkillScriptCatalog, and cleanup', async () => {
    const priorAgentsHome = process.env.LILKA_AGENTS_HOME;
    const harness = await createHooksHarness({ prefix: 'lilka-smoke-hooks' });
    const workspaceRoot = harness.workspace.root;

    try {
      const userId = randomUUID();
      const project = await harness.seedProject({ ownerId: userId });

      const hookFilePath = harness.writeHookFile('smoke.yaml', 'schema: 1\nname: smoke\nevent: session_start\nsteps: []\n');
      expect(existsSync(hookFilePath)).toBe(true);

      const registered = await harness.registerSkillScript({
        skillName: 'smoke-hook-skill',
        originProjectId: project.id,
        scriptName: 'cleanup',
        entrypoint: 'scripts/cleanup.sh',
        content: '#!/bin/sh\nprintf ok\n',
        arguments: [{ name: 'target', description: 'Target argument', required: true, type: 'string' }],
        mode: 0o600,
      });

      const resolved = await harness.skillScriptCatalog.resolve(registered.scriptRef);
      expect(resolved).toMatchObject({
        argv: ['/bin/sh', realpathSync(registered.scriptPath)],
        arguments: [{ required: true, type: 'string' }],
        readRoot: registered.skillDir,
      });

      const draft = {
        owner: { type: 'project' as const, id: project.id },
        event: 'tool_calling_after' as const,
        resolution: 'compose' as const,
        enabled: true,
        order: 0,
        condition: null,
        actions: [
          {
            config: {
              id: randomUUID(),
              kind: 'script' as const,
              enabled: true,
              order: 0,
              condition: null,
              script: { type: 'script' as const, id: registered.scriptRef },
              args: ['safe'],
              timeoutMs: 1000,
              outputLimit: 1024,
            },
            failurePolicy: { kind: 'continue' as const },
            parallel: false,
          },
        ],
      };
      const validation = await harness.configurationRouter.validateHookDraft({ userId }, { draft });
      expect(validation).toEqual({ valid: true, diagnostics: [] });
      const created = await harness.configurationRouter.createHook({ userId }, { draft });
      expect(created.ownerId).toBe(project.id);

      await harness.reset();
      expect(existsSync(registered.scriptPath)).toBe(false);
      expect(existsSync(harness.hooksDir)).toBe(true);
      expect(existsSync(harness.skillsDir)).toBe(true);
    } finally {
      await harness.close();
    }

    expect(existsSync(workspaceRoot)).toBe(false);
    expect(process.env.LILKA_AGENTS_HOME).toBe(priorAgentsHome);
  });

  it('guards PostgreSQL test execution and validates table truncation statements', async () => {
    expect(hasPostgresDatabase({ DATABASE_URL: 'postgres://user:pass@127.0.0.1:5432/lilka' })).toBe(true);
    expect(hasPostgresDatabase({ DATABASE_URL: '' })).toBe(false);
    expect(hasPostgresDatabase({})).toBe(false);

    expect(requireOrSkipPostgresTest({ DATABASE_URL: 'postgres://127.0.0.1/lilka' })).toBe(test);
    expect(requireOrSkipPostgresTest({})).toBe(test.skip);
    expect(() => requireOrSkipPostgresTest({ LILKA_REQUIRE_POSTGRES: 'true' })).toThrow('LILKA_REQUIRE_POSTGRES=true');

    expect(requireOrSkipPostgresDescribe({ DATABASE_URL: 'postgres://127.0.0.1/lilka' })).toBe(describe);
    expect(requireOrSkipPostgresDescribe({})).toBe(describe.skip);
    expect(() => requireOrSkipPostgresDescribe({ LILKA_REQUIRE_POSTGRES: 'true' })).toThrow('LILKA_REQUIRE_POSTGRES=true');

    const executedQueries: string[] = [];
    const fakeDataSource = {
      query: async (sql: string) => {
        executedQueries.push(sql);
      },
    } as unknown as DataSource;

    await resetPostgresTables(fakeDataSource, []);
    expect(executedQueries).toEqual([]);

    await resetPostgresTables(fakeDataSource, ['public.cloud_run', 'api_tenant']);
    expect(executedQueries).toEqual(['TRUNCATE TABLE "public"."cloud_run", "api_tenant" RESTART IDENTITY CASCADE']);

    await expect(resetPostgresTables(fakeDataSource, ['bad; DROP TABLE users'])).rejects.toThrow('Invalid PostgreSQL table identifier');
  });
});
