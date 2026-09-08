import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessEventJournal } from '@/server/lilka/harness/domain/services/harness-event-journal.service';
import { HarnessFilesystemStore } from '@/server/lilka/harness/domain/services/harness-filesystem.store';
import { HarnessManifestParser } from '@/server/lilka/harness/domain/services/harness-manifest-parser.service';
import { HarnessMigrationService } from '@/server/lilka/harness/domain/services/harness-migration.service';
import { HarnessSecurityService } from '@/server/lilka/harness/domain/services/harness-security.service';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-projection-resources-'));
  const security = new HarnessSecurityService();
  const filesystem = new HarnessFilesystemStore(new HarnessManifestParser(security), security);
  const migration = new HarnessMigrationService(filesystem, new HarnessEventJournal(filesystem, security));
  const snapshot = ProjectSnapshotSchema.parse(EMPTY_PROJECT_SNAPSHOT);
  snapshot.harness.commands = [{ ref: 'command:stable', name: 'Original command', description: 'Original description' }];
  await migration.migrateV4(root, snapshot);
  return { root, filesystem, migration, snapshot };
}

it('renames a resource at its stable path and removes only previously projected resources on deletion', async () => {
  const f = await fixture();
  try {
    const original = (await f.filesystem.readManifest(f.root)).resources.command![0].path;
    await f.filesystem.writeResource(f.root, 'resources/commands/user-added.yaml', {
      ref: 'command:user',
      name: 'User authored',
      description: 'Keep this file',
    });
    f.snapshot.harness.commands[0].name = 'Renamed command';
    await f.migration.migrateV4(f.root, f.snapshot);
    expect((await f.filesystem.readManifest(f.root)).resources.command![0].path).toBe(original);
    expect(await f.filesystem.readResource(f.root, original)).toMatchObject({ name: 'Renamed command' });
    f.snapshot.harness.commands = [];
    await f.migration.migrateV4(f.root, f.snapshot);
    expect((await f.filesystem.listResourceFiles(f.root)).filter((path) => path.startsWith('resources/commands/'))).toEqual([
      'resources/commands/user-added.yaml',
    ]);
    expect(await f.filesystem.readResource(f.root, 'resources/commands/user-added.yaml')).toMatchObject({ description: 'Keep this file' });
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('preserves externally edited resources instead of overwriting or deleting them during projection', async () => {
  const f = await fixture();
  try {
    const original = (await f.filesystem.readManifest(f.root)).resources.command![0].path;
    await f.filesystem.writeResource(f.root, original, { ...f.snapshot.harness.commands[0], description: 'External unsaved-to-app edit' });
    f.snapshot.harness.commands[0].description = 'New database description';
    await expect(f.migration.migrateV4(f.root, f.snapshot)).rejects.toThrow('changed outside');
    expect(await f.filesystem.readResource(f.root, original)).toMatchObject({ description: 'External unsaved-to-app edit' });
    f.snapshot.harness.commands = [];
    await expect(f.migration.migrateV4(f.root, f.snapshot)).rejects.toThrow('changed outside');
    expect(await f.filesystem.readResource(f.root, original)).toMatchObject({ description: 'External unsaved-to-app edit' });
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});

it('keeps distinct stable paths when a new resource has the same filename slug as an existing one', async () => {
  const f = await fixture();
  try {
    f.snapshot.harness.commands.unshift({ ref: 'command:new', name: 'Original-command', description: 'Distinct newly created command' });
    await f.migration.migrateV4(f.root, f.snapshot);
    const references = (await f.filesystem.readManifest(f.root)).resources.command!;
    expect(new Set(references.map((item) => item.path)).size).toBe(2);
    const documents = await Promise.all(references.map((item) => f.filesystem.readResource(f.root, item.path)));
    expect(documents).toEqual(expect.arrayContaining([expect.objectContaining({ ref: 'command:stable' }), expect.objectContaining({ ref: 'command:new' })]));
  } finally {
    await rm(f.root, { recursive: true, force: true });
  }
});
