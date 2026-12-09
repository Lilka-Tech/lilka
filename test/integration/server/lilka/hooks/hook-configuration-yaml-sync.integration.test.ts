import { afterAll, beforeAll, expect, it } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { HookDotAgentsService } from '@/server/lilka/hooks/application/services/hook-dotagents.service';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { parseHookYaml, portableHookName } from '@/server/shared/dotagents';
import { LILKA_SQLITE_ENTITIES } from '../../../../shared/lilka-sqlite-test-db';

let db: DataSource;
let workspace: string;
let projectId: string;
let userId: string;
let service: HookConfigurationService;
let agentsHome: string;
let previousAgentsHome: string | undefined;

const draft = () => ({
  owner: { type: 'project' as const, id: projectId },
  event: 'tool_calling_after' as const,
  resolution: 'compose' as const,
  enabled: true,
  order: 0,
  condition: null,
  actions: [
    {
      config: {
        id: randomUUID(),
        kind: 'command' as const,
        enabled: true,
        order: 0,
        condition: null,
        argv: ['true'],
        cwd: 'project' as const,
        timeoutMs: 1000,
        outputLimit: 1000,
        inputTemplate: '',
      },
      failurePolicy: { kind: 'continue' as const },
      parallel: false,
    },
  ],
});

beforeAll(async () => {
  db = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [LILKA_SQLITE_ENTITIES] }).initialize();
  workspace = await mkdtemp(join(tmpdir(), 'lilka-hook-yaml-sync-'));
  agentsHome = await mkdtemp(join(tmpdir(), 'lilka-hook-yaml-home-'));
  previousAgentsHome = process.env.LILKA_AGENTS_HOME;
  process.env.LILKA_AGENTS_HOME = agentsHome;
  projectId = randomUUID();
  userId = randomUUID();
  await db.getRepository(ProjectEntity).save({ id: projectId, name: 'YAML sync', ownerId: userId, localFolderPath: workspace });
  service = new HookConfigurationService(db, undefined, undefined, new HookDotAgentsService(db));
});

afterAll(async () => {
  if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
  await db.destroy();
  await rm(workspace, { recursive: true, force: true });
  await rm(agentsHome, { recursive: true, force: true });
});

it('keeps the owner YAML in sync on create, update and delete', async () => {
  const created = await service.create(userId, draft() as never);
  const path = join(workspace, '.agents', 'hooks', `${portableHookName({ event: 'tool_calling_after', id: created.id, migrationSource: null })}.yaml`);
  expect(await readFile(path, 'utf8')).toContain('event: tool_calling_after');

  const updated = await service.update(userId, created.id, created.revision, { ...draft(), order: 7 } as never);
  expect(await readFile(path, 'utf8')).toContain('order: 7');
  // The YAML carries the same revision the API returns, so a file-backed read
  // can continue the optimistic-concurrency chain.
  expect((parseHookYaml(await readFile(path, 'utf8')) as { revision?: number }).revision).toBe(updated.revision);

  await service.delete(userId, created.id, updated.revision);
  await expect(readFile(path, 'utf8')).rejects.toThrow();

  // User-owned hooks live in the shared agents home, not in a project.
  const userHook = await service.create(userId, { ...draft(), owner: { type: 'user', id: userId } } as never);
  const userPath = join(agentsHome, 'hooks', `${portableHookName({ event: 'tool_calling_after', id: userHook.id, migrationSource: null })}.yaml`);
  expect(await readFile(userPath, 'utf8')).toContain('event: tool_calling_after');
  await service.delete(userId, userHook.id, userHook.revision);
  await expect(readFile(userPath, 'utf8')).rejects.toThrow();
});
