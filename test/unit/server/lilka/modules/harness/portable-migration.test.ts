import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PortableMigrationService } from '@/server/lilka/harness/portable/portable-migration.service';
import type { ResolvedPortableRoot } from '@/server/lilka/harness/portable/portable-root.types';

const roots: string[] = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));
async function root() {
  const value = await mkdtemp(join(tmpdir(), 'lilka-portable-migration-'));
  roots.push(value);
  return value;
}

describe('PortableMigrationService', () => {
  it('previews without writes and migrates an embedded root with a backup', async () => {
    const workspace = await root();
    const legacy = join(workspace, '.lilka');
    const destination = join(workspace, '.agents');
    await mkdir(join(legacy, 'resources', 'guides'), { recursive: true });
    await writeFile(join(legacy, 'resources', 'guides', 'one.md'), '# Guide\n');
    const location: ResolvedPortableRoot = {
      mode: 'workspace',
      root: destination,
      projectRoot: workspace,
      repositoryRoot: workspace,
      ownershipBoundary: destination,
      legacyRoot: legacy,
      formatVersion: 1,
      migrationState: 'required',
    };
    const migration = new PortableMigrationService();
    const preview = await migration.preview(location, [{ source: 'resources/guides/one.md', destination: 'guides/general/one.md' }]);
    expect(preview.canMigrate).toBe(true);
    expect(await readFile(join(legacy, 'resources', 'guides', 'one.md'), 'utf8')).toBe('# Guide\n');
    await expect(readFile(join(destination, 'guides', 'general', 'one.md'))).rejects.toThrow();
    const result = await migration.execute(preview);
    expect(await readFile(join(destination, 'guides', 'general', 'one.md'), 'utf8')).toBe('# Guide\n');
    expect(await readFile(join(result.backupPath, 'resources', 'guides', 'one.md'), 'utf8')).toBe('# Guide\n');
  });

  it('blocks collisions before writing', async () => {
    const workspace = await root();
    const legacy = join(workspace, '.lilka');
    await mkdir(legacy);
    await writeFile(join(legacy, 'one.md'), 'one');
    await writeFile(join(legacy, 'two.md'), 'two');
    const location: ResolvedPortableRoot = {
      mode: 'workspace',
      root: join(workspace, '.agents'),
      projectRoot: workspace,
      repositoryRoot: workspace,
      ownershipBoundary: join(workspace, '.agents'),
      legacyRoot: legacy,
      formatVersion: 1,
      migrationState: 'required',
    };
    const preview = await new PortableMigrationService().preview(location, [
      { source: 'one.md', destination: 'guides/type/a.md' },
      { source: 'two.md', destination: 'guides/type/A.md' },
    ]);
    expect(preview.canMigrate).toBe(false);
    expect(preview.conflicts[0]).toContain('duplicate destination');
  });

  it('inventories legacy files and reports ignored AGENTS.md without writing the target', async () => {
    const workspace = await root();
    const legacy = join(workspace, '.lilka');
    await mkdir(join(legacy, 'nested'), { recursive: true });
    await writeFile(join(legacy, 'manifest.yaml'), 'schemaVersion: 2\n');
    await writeFile(join(legacy, 'nested', 'AGENTS.md'), 'ignored');
    const destination = join(workspace, '.agents');
    const preview = await new PortableMigrationService().previewLegacy({
      mode: 'workspace',
      root: destination,
      projectRoot: workspace,
      repositoryRoot: workspace,
      ownershipBoundary: destination,
      legacyRoot: legacy,
      formatVersion: 1,
      migrationState: 'required',
    });
    expect(preview).toMatchObject({ files: 2, canMigrate: true, ignoredInstructions: ['nested/AGENTS.md'] });
    await expect(readFile(destination)).rejects.toThrow();
  });
});
