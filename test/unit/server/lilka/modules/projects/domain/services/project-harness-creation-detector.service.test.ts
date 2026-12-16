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

async function writePortableHarness(projectRoot: string): Promise<string> {
  const harness = join(projectRoot, '.agents');
  await mkdir(join(harness, 'tools'), { recursive: true });
  await writeFile(join(harness, 'tools', 'ping.ts'), 'export default {};\n');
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

  it('detects a valid .agents directory with portable artifacts (without config.yaml) for adoption', async () => {
    const projectRoot = await root();
    await writePortableHarness(projectRoot);

    expect(await detector.inspect(projectRoot)).toMatchObject({
      status: 'pending_review',
      manifestVersion: 1,
      originId: null,
      resourceCounts: {},
      eventCount: 0,
      diagnostics: [],
    });
  });

  it('reports absent when .agents exists but contains no portable DotAgents folders', async () => {
    const emptyRoot = await root();
    await mkdir(join(emptyRoot, '.agents'), { recursive: true });
    expect(await detector.inspect(emptyRoot)).toMatchObject({ status: 'absent', manifestVersion: null });
  });

  it('rejects a symlinked .agents root without following it', async () => {
    const projectRoot = await root();
    const external = await root();
    await writePortableHarness(external);
    await symlink(join(external, '.agents'), join(projectRoot, '.agents'));
    expect(await detector.inspect(projectRoot)).toMatchObject({ status: 'invalid' });
  });
});
