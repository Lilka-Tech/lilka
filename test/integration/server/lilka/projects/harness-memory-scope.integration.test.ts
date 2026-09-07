import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { MemoryEntryEntity } from '@/server/lilka/memories/domain/entities/memory-entry.entity';
import { MemoryProfileEntity } from '@/server/lilka/memories/domain/entities/memory-profile.entity';
import { MemoryScopeSettingEntity } from '@/server/lilka/memories/domain/entities/memory-scope-setting.entity';
import { MemoryRepositoryAdapter } from '@/server/lilka/memories/outbound/adapters/memory.repository.adapter';
import { HarnessProjectionRefreshService } from '@/server/lilka/harness/domain/services/harness-projection-refresh.service';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';

it('does not project legacy memory CRUD, profiles or settings from either user or project scope', async () => {
  const db = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [MemoryEntryEntity, MemoryProfileEntity, MemoryScopeSettingEntity],
    synchronize: true,
  }).initialize();
  const memory = new MemoryRepositoryAdapter(
    db.getRepository(MemoryEntryEntity),
    db.getRepository(MemoryProfileEntity),
    db.getRepository(MemoryScopeSettingEntity),
  );
  const project = { id: crypto.randomUUID(), localFolderPath: '/qa', harnessSharingEnabled: true, harnessAdoptionStatus: 'adopted' };
  let writes = 0;
  const refresh = new HarnessProjectionRefreshService(
    { findAll: async () => [project], findById: async () => project } as never,
    { execute: async () => ({}) } as never,
    { isConfigured: async () => true } as never,
    { resolveForProject: () => ({ harnessRoot: '/qa/.lilka' }) } as never,
    {
      migrateV4: async () => {
        writes++;
      },
    } as never,
    db,
    { warn: () => undefined } as never,
  );
  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  try {
    refresh.onApplicationBootstrap();
    await delay(50);
    writes = 0;
    for (const scopeType of [MemoryScopeType.USER]) {
      const scope = { scopeType, scopeId: crypto.randomUUID() as never };
      const entry = await memory.createMemory({ ...scope, title: 'Private QA', content: 'Private initial', active: true });
      await memory.updateMemory(entry.id, { content: 'Private updated' });
      await memory.deleteMemory(entry.id);
      await memory.upsertProfile({ ...scope, content: 'Private profile initial' });
      await memory.upsertProfile({ ...scope, content: 'Private profile updated' });
      await memory.upsertScopeSetting({ ...scope, enabled: true, maxContextEntries: 8 });
      await memory.upsertScopeSetting({ ...scope, enabled: false, maxContextEntries: 9 });
    }
    await delay(500);
    expect(writes).toBe(0);
    const scope = { scopeType: MemoryScopeType.PROJECT, scopeId: project.id as never };
    const entry = await memory.createMemory({ ...scope, title: 'Project QA', content: 'Project initial', active: true });
    await memory.updateMemory(entry.id, { content: 'Project updated' });
    await memory.upsertProfile({ ...scope, content: 'Project profile' });
    await memory.upsertScopeSetting({ ...scope, enabled: false, maxContextEntries: 7 });
    await delay(500);
    expect(writes).toBe(0);
    await memory.deleteMemory(entry.id);
    await delay(500);
    expect(writes).toBe(0);
    const moved = await memory.createMemory({ ...scope, title: 'Move QA', content: 'Project before move', active: true });
    await delay(500);
    expect(writes).toBe(0);
    await memory.updateMemory(moved.id, { scopeType: MemoryScopeType.USER, scopeId: crypto.randomUUID() as never });
    await delay(500);
    expect(writes).toBe(0);
    await memory.updateMemory(moved.id, { content: 'Now private' });
    await delay(500);
    expect(writes).toBe(0);
  } finally {
    refresh.onApplicationShutdown();
    await db.destroy();
  }
}, 10_000);
