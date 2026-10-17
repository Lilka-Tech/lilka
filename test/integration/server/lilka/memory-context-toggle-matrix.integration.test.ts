import 'reflect-metadata';
import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { NativeMemoryStoreService } from '@/server/lilka/memories/domain/services/native-memory-store.service';

it('N02/N04/N07 persists all principal toggle combinations and keeps hook retrieval private across an account switch', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'memory-toggle-matrix-'));
  const db = await new DataSource({
    type: 'sqlite',
    database: join(directory, 'memory.sqlite'),
    entities: [],
  }).initialize();
  try {
    const store = new NativeMemoryStoreService(db);
    const user = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: MemoryStoreScopeType.USER, id: 'account-A' },
    };
    const project = { id: 'project-P', injectMemoryContext: true };
    const projectInput = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: MemoryStoreScopeType.PROJECT, id: project.id },
      project,
    };
    await store.write(user, { path: 'memory.md', body: 'PRIVATE_A_MAIN' });
    await store.write(projectInput, {
      path: 'memory.md',
      body: 'PROJECT_P_MAIN',
    });
    await store.write(user, {
      path: 'facts/secondary.md',
      body: 'PRIVATE_A_SECONDARY',
    });
    await store.write(projectInput, {
      path: 'facts/secondary.md',
      body: 'PROJECT_P_SECONDARY',
    });
    let account = 'account-A';
    let changeDuringRead = false;
    const service = new MemoryContextService(
      store,
      { findOneBy: async () => project } as never,
      {
        execute: async () => ({
          id: 'local-install',
          activeAccountId: account,
        }),
      } as never,
      {
        migrate: async () => ({ conflicts: 0 }),
        principalConfiguration: async () => ({ pending: false }),
      } as never,
      undefined,
      {
        retrieve: async (input: typeof user) => {
          if (changeDuringRead && input.scope.type === MemoryStoreScopeType.USER) account = 'account-B';
          return {
            records: [await store.read(input, 'memory.md'), await store.read(input, 'facts/secondary.md')].filter(Boolean),
          };
        },
      } as never,
    );
    for (const userToggle of [false, true])
      for (const projectToggle of [false, true]) {
        await store.setInjection(user, userToggle);
        project.injectMemoryContext = projectToggle;
        const principal = await service.build({
          userProfileId: account,
          projectId: project.id,
        });
        expect(Boolean(principal.userMemory?.profile)).toBe(userToggle);
        expect(Boolean(principal.projectMemory?.profile)).toBe(projectToggle);
        const secondary = await service.build({
          userProfileId: account,
          projectId: project.id,
          retrieval: true,
        });
        expect(secondary.userMemory?.entries[0]?.content).toBe('PRIVATE_A_SECONDARY');
        expect(secondary.projectMemory?.entries[0]?.content).toBe('PROJECT_P_SECONDARY');
        expect(secondary.userMemory?.profile).toBeUndefined();
        expect(secondary.projectMemory?.profile).toBeUndefined();
      }
    changeDuringRead = true;
    const switched = await service.build({
      userProfileId: 'account-A',
      projectId: project.id,
      retrieval: true,
    });
    expect(switched.userMemory).toBeUndefined();
    expect(switched.warnings?.[0]?.reason).toContain('Active account changed');
    expect(switched.projectMemory).toBeUndefined();
    expect(switched.warnings).toEqual(expect.arrayContaining([expect.objectContaining({ scopeType: 'project', code: 'account-changed' })]));
    const next = await service.build({
      userProfileId: 'account-B',
      projectId: project.id,
      retrieval: true,
    });
    expect(next.userMemory).toBeUndefined();
    expect(JSON.stringify(next)).not.toContain('PRIVATE_A');
  } finally {
    await db.destroy();
    await rm(directory, { recursive: true, force: true });
  }
});
