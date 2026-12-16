import { expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { DesktopTrpcContext } from '@/server/lilka/user-settings/inbound/middlewares/desktop-trpc.context';

test('local installation owns new projects without login and remains separate from signed-in accounts', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'lilka-offline-principal-'));
  const old = Object.fromEntries(['LILKA_DATA_DIR', 'LILKA_MEMORY_USER_ROOT', 'LILKA_MEMORY_PROJECT_ROOT'].map((k) => [k, process.env[k]]));
  process.env.LILKA_DATA_DIR = root;
  process.env.LILKA_MEMORY_USER_ROOT = path.join(root, 'memory/users');
  process.env.LILKA_MEMORY_PROJECT_ROOT = path.join(root, 'memory/projects');
  const { createLilkaAppHarness } = await import('../../../../harnesses/lilka-server.harness');
  const server = await createLilkaAppHarness({ skipSeeds: true, dataDir: root });
  const rpc = async (name: string, input: unknown, mutate = false) => {
    const response = await fetch(
      `${server.baseUrl}/trpc/${name}${mutate ? '' : '?input=' + encodeURIComponent(JSON.stringify(input))}`,
      mutate ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) } : {},
    );
    const body: any = await response.json();
    if (body.error) throw new Error(body.error.message);
    return body.result.data;
  };
  try {
    const db = server.app.get(DataSource);
    // Prove context itself creates the stable first-use identity, before any login.
    await db.getRepository(UserSettingsEntity).createQueryBuilder().delete().execute();
    const context = server.app.get(DesktopTrpcContext);
    const concurrent = await Promise.all(Array.from({ length: 8 }, () => context.create({} as never)));
    expect(new Set(concurrent.map((ctx) => ctx.userId)).size).toBe(1);
    expect(await db.getRepository(UserSettingsEntity).count()).toBe(1);
    const local = concurrent[0]!;
    expect(local.userId).toBeTruthy();
    expect(await context.create({} as never)).toEqual(local);
    const settings = await server.app.get(GetOrCreateDefaultUserSettingsUseCase).execute();
    expect(settings.activeAccountId ?? null).toBeNull();
    expect(settings.id).toBe(local.userId!);
    await mkdir(path.join(root, 'workspace'));
    const project = await rpc('projectRouter.createProject', { name: 'Offline local project', localFolderPath: path.join(root, 'workspace') }, true);
    expect(project.ownerId).toBe(local.userId!);
    const actionId = randomUUID();
    const draft = {
      owner: { type: 'project', id: project.id },
      event: 'tool_calling_after',
      resolution: 'compose',
      enabled: true,
      order: 0,
      condition: null,
      actions: [
        {
          config: { id: actionId, kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'rtk' }, config: {} },
          failurePolicy: { kind: 'continue' },
        },
      ],
    };
    const hook = await rpc('hookConfigurationRouter.createHook', { draft }, true);
    expect(hook.ownerId).toBe(project.id);
    const secret = await rpc(
      'localSecretRouter.createUserProjectSecret',
      { projectId: project.id, name: 'LOCAL_SYNTHETIC', value: 'synthetic-local-only' },
      true,
    );
    expect((await rpc('localSecretRouter.listUserProjectSecrets', { projectId: project.id })).map((x: any) => x.id)).toContain(secret.id);
    expect(await server.app.get(HistoryService).principal()).toBe(local.userId!);
    const legacy = await db.getRepository(ProjectEntity).save({ name: 'Unclaimed local legacy', ownerId: null });
    await expect(rpc('hookConfigurationRouter.listHooks', { owner: { type: 'project', id: legacy.id } })).rejects.toThrow('HOOK_OWNER_LEGACY_UNVERIFIED');
    const copy = await rpc('projectRouter.cloneLocalProjectSnapshot', { projectId: legacy.id }, true);
    expect(copy.ownerId).toBe(local.userId!);
    expect(copy.localFolderPath).toBeNull();
    expect((await db.getRepository(ProjectEntity).findOneByOrFail({ id: legacy.id })).ownerId).toBeNull();
    expect(await rpc('hookConfigurationRouter.listHooks', { owner: { type: 'project', id: copy.id } })).toEqual([]);
    const account = randomUUID();
    await rpc('userSettingsRouter.syncActiveAccount', { userId: account, clientRevision: 1 }, true);
    expect((await context.create({} as never)).userId).toBe(account);
    expect(await server.app.get(HistoryService).principal()).toBe(account);
    await expect(rpc('hookConfigurationRouter.listHooks', { owner: { type: 'project', id: project.id } })).rejects.toThrow('HOOK_OWNER_FORBIDDEN');
    expect(await rpc('localSecretRouter.listUserProjectSecrets', { projectId: project.id })).toEqual([]);
    await expect(rpc('localSecretRouter.revealUserProjectSecret', { projectId: project.id, secretId: secret.id }, true)).rejects.toThrow('Secret not found');
    const accountSecret = await rpc(
      'localSecretRouter.createUserProjectSecret',
      { projectId: project.id, name: 'ACCOUNT_SYNTHETIC', value: 'synthetic-account-only' },
      true,
    );
    await rpc('userSettingsRouter.syncActiveAccount', { userId: null, clientRevision: 2 }, true);
    expect((await context.create({} as never)).userId).toBe(local.userId!);
    expect((await rpc('localSecretRouter.revealUserProjectSecret', { projectId: project.id, secretId: secret.id }, true)).value).toBe('synthetic-local-only');
    await expect(rpc('localSecretRouter.revealUserProjectSecret', { projectId: project.id, secretId: accountSecret.id }, true)).rejects.toThrow(
      'Secret not found',
    );
    expect((await rpc('hookConfigurationRouter.listHooks', { owner: { type: 'project', id: project.id } })).map((x: any) => x.id)).toContain(hook.id);
    expect((await db.getRepository(ProjectEntity).findOneByOrFail({ id: project.id })).ownerId).toBe(local.userId!);
  } finally {
    await server.close();
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await rm(root, { recursive: true, force: true });
  }
}, 20000);
