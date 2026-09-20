import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { ProjectHarnessCreationDetectorService } from '@/server/lilka/projects/domain/services/project-harness-creation-detector.service';

const temporaryDirectories: string[] = [];

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-create-detection-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function validHarness(projectRoot: string, version = 2): Promise<string> {
  const harness = join(projectRoot, '.agents');
  await mkdir(join(harness, 'resources', 'skills'), { recursive: true });
  await mkdir(join(harness, 'events'), { recursive: true });
  await writeFile(
    join(harness, 'manifest.yaml'),
    stringify({
      schemaVersion: version,
      project: { id: 'shared-project', originId: 'origin-project', name: 'Shared' },
      resources: { skill: [{ id: 'review', path: 'resources/skills/review.yaml' }] },
      trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
    }),
  );
  await writeFile(join(harness, 'workspace.yaml'), stringify({ schemaVersion: 1, repositories: [] }));
  await writeFile(join(harness, 'resources', 'skills', 'review.yaml'), stringify({ id: 'review', name: 'Review' }));
  return harness;
}

describe('ProjectHarnessCreationDetectorService', () => {
  const detector = new ProjectHarnessCreationDetectorService();

  afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it('reports absence without writing a Harness', async () => {
    const projectRoot = await root();
    expect(await detector.inspect(projectRoot)).toMatchObject({ status: 'absent', harnessPath: join(projectRoot, '.agents') });
  });

  it('detects a complete compatible Harness with a review summary', async () => {
    const projectRoot = await root();
    await validHarness(projectRoot);

    expect(await detector.inspect(projectRoot)).toMatchObject({
      status: 'pending_review',
      manifestVersion: 2,
      originId: 'origin-project',
      resourceCounts: { skill: 1 },
      eventCount: 0,
    });
  });

  it('accepts a compatible v1 manifest and reports its source version', async () => {
    const projectRoot = await root();
    await validHarness(projectRoot, 1);
    expect(await detector.inspect(projectRoot)).toMatchObject({ status: 'pending_review', manifestVersion: 1 });
  });

  it('returns invalid for future manifests and broken references without blocking project persistence', async () => {
    const futureRoot = await root();
    await validHarness(futureRoot, 99);
    expect(await detector.inspect(futureRoot)).toMatchObject({ status: 'invalid' });

    const brokenRoot = await root();
    const harness = await validHarness(brokenRoot);
    await rm(join(harness, 'resources', 'skills', 'review.yaml'));
    expect(await detector.inspect(brokenRoot)).toMatchObject({ status: 'invalid' });
  });

  it('rejects a symlinked .agents root without following it', async () => {
    const projectRoot = await root();
    const external = await root();
    await validHarness(external);
    await symlink(join(external, '.agents'), join(projectRoot, '.agents'));
    expect(await detector.inspect(projectRoot)).toMatchObject({ status: 'invalid' });
  });

  for (const entry of ['manifest.yaml', 'workspace.yaml', 'resources', 'events']) {
    it(`rejects an external symlink at ${entry} before accepting discovery`, async () => {
      const projectRoot = await root();
      const harness = await validHarness(projectRoot);
      const external = join(await root(), entry);
      await rename(join(harness, entry), external);
      await symlink(external, join(harness, entry));
      expect(await detector.inspect(projectRoot)).toMatchObject({ status: 'invalid' });
    });
  }

  it('detects a divergent script tool source before offering import', async () => {
    const projectRoot = await root();
    const harness = await validHarness(projectRoot);
    await mkdir(join(harness, 'resources', 'tools', 'sample', 'src'), { recursive: true });
    await writeFile(
      join(harness, 'resources', 'tools', 'sample', 'tool.yaml'),
      stringify({ id: 'sample', artifact: { executor: { type: 'script', files: { 'main.ts': 'expected' } } } }),
    );
    await writeFile(join(harness, 'resources', 'tools', 'sample', 'src', 'main.ts'), 'different');
    const manifestPath = join(harness, 'manifest.yaml');
    const manifest = stringify({
      schemaVersion: 2,
      project: { id: 'shared-project', name: 'Shared' },
      resources: {
        skill: [{ id: 'review', path: 'resources/skills/review.yaml' }],
        tool: [{ id: 'sample', path: 'resources/tools/sample/tool.yaml' }],
      },
      trust: { executableChanges: 'review-required', externalLinks: 'review-required' },
    });
    await writeFile(manifestPath, manifest);

    const discovery = await detector.inspect(projectRoot);
    expect(discovery.status).toBe('invalid');
    expect(discovery.diagnostics.some((message) => message.includes('divergente'))).toBe(true);
  });
});
