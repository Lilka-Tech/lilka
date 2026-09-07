import { afterEach, describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { ProjectWorkspaceSnapshotMigrationSeed } from '@/server/lilka/projects/outbound/seed/project-workspace-snapshot-migration.seed';

let source: DataSource | undefined;

afterEach(async () => {
  if (source?.isInitialized) await source.destroy();
  source = undefined;
});

describe('ProjectWorkspaceSnapshotMigrationSeed', () => {
  it('creates normalized workspace tables idempotently', async () => {
    source = await new DataSource({ type: 'sqlite', database: ':memory:' }).initialize();
    const migration = new ProjectWorkspaceSnapshotMigrationSeed(source);
    await migration.onApplicationBootstrap();
    await migration.onApplicationBootstrap();
    const tables = (await source.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'project_workspace_%' ORDER BY name",
    )) as Array<{ name: string }>;
    expect(tables.map(({ name }) => name)).toEqual([
      'project_workspace_bundle_entity',
      'project_workspace_lineage_entity',
      'project_workspace_promotion_entity',
      'project_workspace_revision_entity',
      'project_workspace_revision_set_entity',
    ]);
  });
});
