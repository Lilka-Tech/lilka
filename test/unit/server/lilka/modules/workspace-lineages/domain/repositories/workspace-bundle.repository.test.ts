import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { WorkspaceBundleEntity } from '@/server/lilka/workspace-lineages/domain/entities/workspace-bundle.entity';
import { WorkspaceBundleStatus } from '@/server/lilka/workspace-lineages/domain/enums/workspace-lineage.enum';
import { WorkspaceBundleRepository } from '@/server/lilka/workspace-lineages/domain/repositories/workspace-bundle.repository';

async function createRepository() {
  const dataSource = await new DataSource({
    type: 'sqlite',
    database: ':memory:',
    entities: [WorkspaceBundleEntity],
    synchronize: true,
  }).initialize();
  return { dataSource, repository: new WorkspaceBundleRepository(dataSource.getRepository(WorkspaceBundleEntity)) };
}

describe('WorkspaceBundleRepository', () => {
  it('excludes legacy (schemaVersion 0) bundles from findReconcilable', async () => {
    const { dataSource, repository } = await createRepository();
    try {
      const legacy = await repository.create({ sourceRootPath: '/legacy', status: WorkspaceBundleStatus.ACTIVE, schemaVersion: 0 });
      const composite = await repository.create({ sourceRootPath: '/composite', status: WorkspaceBundleStatus.ACTIVE, schemaVersion: 1 });

      const reconcilable = await repository.findReconcilable();

      expect(reconcilable.map((bundle) => bundle.id)).toEqual([composite.id]);
      expect(reconcilable.map((bundle) => bundle.id)).not.toContain(legacy.id);
    } finally {
      await dataSource.destroy();
    }
  });

  it('excludes a bundle whose membership backoff has not elapsed yet, and includes it once it has', async () => {
    const { dataSource, repository } = await createRepository();
    try {
      const bundle = await repository.create({ sourceRootPath: '/composite', status: WorkspaceBundleStatus.ACTIVE, schemaVersion: 1 });
      await repository.update(bundle.id, { membershipReconciliationBackoffUntil: new Date(Date.now() + 60_000) });

      expect(await repository.findReconcilable()).toEqual([]);

      await repository.update(bundle.id, { membershipReconciliationBackoffUntil: new Date(Date.now() - 1) });

      expect((await repository.findReconcilable()).map((found) => found.id)).toEqual([bundle.id]);
    } finally {
      await dataSource.destroy();
    }
  });

  it('applies growing exponential backoff on repeated failures and resets it on success', async () => {
    const { dataSource, repository } = await createRepository();
    try {
      const bundle = await repository.create({ sourceRootPath: '/composite', status: WorkspaceBundleStatus.ACTIVE, schemaVersion: 1 });

      await repository.recordReconciliationFailure(bundle.id, 'boom');
      const afterFirstFailure = await repository.findById(bundle.id);
      expect(afterFirstFailure?.membershipReconciliationFailureCount).toBe(1);
      expect(afterFirstFailure?.preparationError).toBe('boom');
      const firstBackoff = afterFirstFailure?.membershipReconciliationBackoffUntil?.getTime() ?? 0;
      expect(firstBackoff).toBeGreaterThan(Date.now());

      await repository.recordReconciliationFailure(bundle.id, 'boom again');
      const afterSecondFailure = await repository.findById(bundle.id);
      expect(afterSecondFailure?.membershipReconciliationFailureCount).toBe(2);
      const secondBackoff = afterSecondFailure?.membershipReconciliationBackoffUntil?.getTime() ?? 0;
      expect(secondBackoff - Date.now()).toBeGreaterThan(firstBackoff - Date.now());

      await repository.recordReconciliationSuccess(bundle.id);
      const afterSuccess = await repository.findById(bundle.id);
      expect(afterSuccess?.membershipReconciliationFailureCount).toBe(0);
      expect(afterSuccess?.membershipReconciliationBackoffUntil).toBeNull();
    } finally {
      await dataSource.destroy();
    }
  });
});
