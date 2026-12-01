import { expect, mock, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TriggerRuntimeRegistrationAdapter } from '@/server/lilka/triggers/outbound/adapters/trigger-runtime-registration.adapter';

// Dedicated isolated file: restart the real Nest modules with the same synthetic DB.
test('restores a persisted one-shot after restart and does not redispatch its consumed claim', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'lilka-cron-persistence-'));
  const prior = { data: process.env.LILKA_DATA_DIR, users: process.env.LILKA_MEMORY_USER_ROOT, projects: process.env.LILKA_MEMORY_PROJECT_ROOT };
  process.env.LILKA_DATA_DIR = root;
  process.env.LILKA_MEMORY_USER_ROOT = path.join(root, 'memory/users');
  process.env.LILKA_MEMORY_PROJECT_ROOT = path.join(root, 'memory/projects');
  let firstBoot = true;
  mock.module('../../../../shared/lilka-sqlite-test-db', () => ({
    lilkaSqliteTypeOrmRoot: () => {
      const synchronize = firstBoot;
      firstBoot = false;
      return {
        type: 'sqlite',
        database: path.join(root, 'persist.sqlite'),
        entities: [path.resolve('src/server/lilka/**/*.entity.ts')],
        synchronize,
        autoLoadEntities: true,
      };
    },
  }));
  const { createCodeE2EServer } = await import('../../../../e2e/lilka/code/setup');
  let server: Awaited<ReturnType<typeof createCodeE2EServer>> | undefined;
  let base: string;
  const rpc = async (name: string, input: unknown, mutation = false) => {
    const response = await fetch(
      `${base}/trpc/${name}${mutation ? '' : `?input=${encodeURIComponent(JSON.stringify(input))}`}`,
      mutation ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) } : {},
    );
    const body: any = await response.json();
    if (body.error) throw new Error(body.error.message);
    return body.result.data;
  };
  try {
    server = await createCodeE2EServer();
    base = server.baseUrl;
    await mkdir(path.join(root, 'workspace'));
    const project = await rpc('projectRouter.createProject', { name: 'Persisted schedule QA', localFolderPath: path.join(root, 'workspace') }, true);
    const seeded: any = await fetch(`${base}/__e2e/agent/seed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Persisted QA agent', projectId: project.id }),
    }).then((r) => r.json());
    const conversation = await rpc(
      'conversationRouter.createConversation',
      { title: 'Persisted scheduler QA', kind: 'agent', targetId: seeded.agentId, projectId: project.id },
      true,
    );
    const trigger = await rpc(
      'triggerRouter.createTrigger',
      {
        projectId: project.id,
        type: 'cron',
        name: 'Persisted one shot',
        cronExpression: '* * * * *',
        timezone: 'UTC',
        scheduledAt: new Date(Date.now() + 3000).toISOString(),
        runOnce: true,
        conversationId: conversation.id,
        agentId: seeded.agentId,
        resumePrompt: 'Synthetic restart QA',
      },
      true,
    );
    await server.app.close();
    server = undefined;
    await new Promise((resolve) => setTimeout(resolve, 3100));
    server = await createCodeE2EServer();
    base = server.baseUrl;
    await server.app.get(TriggerRuntimeRegistrationAdapter).syncRuntime();
    let observed: any;
    const until = Date.now() + 5000;
    do {
      observed = (await rpc('triggerRouter.queryTriggers', { projectId: project.id })).find((item: any) => item.id === trigger.id);
      if (observed?.scheduler?.lastRunId) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    } while (Date.now() < until);
    expect(observed.scheduler.lastRunId).toBeTruthy();
    expect(observed.isActive).toBe(false);
    const last = observed.scheduler.lastAttemptAt;
    await server.app.close();
    server = undefined;
    server = await createCodeE2EServer();
    base = server.baseUrl;
    await server.app.get(TriggerRuntimeRegistrationAdapter).syncRuntime();
    await new Promise((resolve) => setTimeout(resolve, 150));
    const after = (await rpc('triggerRouter.queryTriggers', { projectId: project.id })).find((item: any) => item.id === trigger.id);
    expect(after.scheduler.lastAttemptAt).toBe(last);
    expect(after.scheduler.registered).toBe(false);
  } finally {
    await server?.app.close();
    for (const [key, value] of [
      ['LILKA_DATA_DIR', prior.data],
      ['LILKA_MEMORY_USER_ROOT', prior.users],
      ['LILKA_MEMORY_PROJECT_ROOT', prior.projects],
    ]) {
      if (value === undefined) delete process.env[key!];
      else process.env[key!] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
}, 20000);
