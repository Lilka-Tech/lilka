import { expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ProjectSyncMappingEntity } from '@/server/lilka/projects/domain/entities/project-sync-mapping.entity';
import { HarnessRefResolverService } from '@/server/lilka/projects/domain/services/harness-ref-resolver.service';
import { TypeOrmProjectSyncMappingRepository } from '@/server/lilka/projects/outbound/adapters/typeorm-project-sync-mapping.repository';

it('keeps concurrent snapshot reference resolution and registration idempotent', async () => {
  const dataSource = await new DataSource({ type: 'sqlite', database: ':memory:', synchronize: true, entities: [ProjectSyncMappingEntity] }).initialize();
  try {
    const repository = new TypeOrmProjectSyncMappingRepository(dataSource.getRepository(ProjectSyncMappingEntity));
    const resolver = new HarnessRefResolverService(repository, dataSource);
    const localId = '00000000-0000-4000-8000-000000000081';
    const outputs = await Promise.allSettled(Array.from({ length: 24 }, () => resolver.getOrCreateHarnessRef('project-1', 'message', localId)));
    expect(outputs.filter((result) => result.status === 'rejected')).toEqual([]);
    expect(new Set(outputs.map((result) => result.status === 'fulfilled' && result.value))).toEqual(new Set([`message:${localId}`]));
    const registrations = await Promise.allSettled(
      Array.from({ length: 24 }, () =>
        repository.upsert({ projectId: 'project-1', entityType: 'message', harnessRef: 'message:imported', localId: 'imported-local' }),
      ),
    );
    expect(registrations.filter((result) => result.status === 'rejected')).toEqual([]);
    expect(await dataSource.getRepository(ProjectSyncMappingEntity).count()).toBe(2);
  } finally {
    await dataSource.destroy();
  }
});
