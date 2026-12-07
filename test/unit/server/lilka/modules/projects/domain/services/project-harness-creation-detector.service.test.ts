import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectHarnessCreationDetectorService } from '@/server/lilka/projects/domain/services/project-harness-creation-detector.service';

const temporaryDirectories: string[] = [];

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-create-detection-'));
  temporaryDirectories.push(directory);
  return directory;
}

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    project: { id: 'origin-project', name: 'Shared' },
    resources: [],
    aliases: {},
    migration: { source: 'embedded', sourceVersion: 2, migratedAt: new Date().toISOString(), backupPath: null, incomplete: false },
    checkpoint: { reconciledAt: null, revision: 0 },
    tombstones: [],
    extensions: {},
    ...overrides,
  };
}

async function writeManifest(projectRoot: string, value: unknown = manifest()): Promise<string> {
  const harness = join(projectRoot, '.agents');
  await mkdir(harness, { recursive: true });
  await writeFile(join(harness, 'lilka.json'), JSON.stringify(value));
  return harness;
}

describe('ProjectHarnessCreationDetectorService', () => {
  const detector = new ProjectHarnessCreationDetectorService();

  afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it('reports absence without writing a Harness', async () => {
    const projectRoot = await root();
    expect(await detector.inspect(projectRoot)).toMatchObject({
      status: 'absent',
      harnessPath: join(projectRoot, '.agents'),
      manifestVersion: null,
    });
  });

  it('detects a compatible portable manifest for review', async () => {
    const projectRoot = await root();
    await writeManifest(projectRoot);

    expect(await detector.inspect(projectRoot)).toMatchObject({
      status: 'pending_review',
      manifestVersion: 1,
      originId: 'origin-project',
      resourceCounts: {},
      eventCount: 0,
      diagnostics: [],
    });
  });

  it('returns invalid for an incomplete migration instead of offering import', async () => {
    const projectRoot = await root();
    await writeManifest(projectRoot, manifest({ migration: { ...manifest().migration, incomplete: true } }));
    expect(await detector.inspect(projectRoot)).toMatchObject({ status: 'invalid' });
  });

  it('returns invalid for malformed manifests and future schema versions', async () => {
    const malformedRoot = await root();
    const harness = await writeManifest(malformedRoot);
    await writeFile(join(harness, 'lilka.json'), '{not json');
    expect(await detector.inspect(malformedRoot)).toMatchObject({ status: 'invalid' });

    const futureRoot = await root();
    await writeManifest(futureRoot, manifest({ schemaVersion: 99 }));
    expect(await detector.inspect(futureRoot)).toMatchObject({ status: 'invalid' });
  });

  it('rejects a symlinked .agents root without following it', async () => {
    const projectRoot = await root();
    const external = await root();
    await writeManifest(external);
    await symlink(join(external, '.agents'), join(projectRoot, '.agents'));
    expect(await detector.inspect(projectRoot)).toMatchObject({ status: 'invalid' });
  });
});
