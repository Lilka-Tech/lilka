import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RegisteredSkillScriptCatalog } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';

test('registered hooks execute a canonical script path when skills storage is a symlink', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-hook-symlink-'));
  const previousAgentsHome = process.env.LILKA_AGENTS_HOME;
  process.env.LILKA_AGENTS_HOME = directory;
  try {
    const storage = join(directory, 'real-skills');
    await mkdir(join(storage, 'audit'), { recursive: true });
    await writeFile(join(storage, 'audit', 'run.py'), 'print("audit")\n');
    await symlink(storage, join(directory, 'skills'));
    const catalog = new RegisteredSkillScriptCatalog(
      { getRepository: () => ({ findOneBy: async () => ({ id: 'skill', name: 'audit' }) }) } as never,
      { getSkillScripts: async () => [{ name: 'run', entrypoint: 'run.py', arguments: [] }] } as never,
      { syncToFilesystem: async () => undefined } as never,
    );
    const result = await catalog.resolve('skill:run');
    expect(result?.argv).toEqual(['python3', await realpath(join(storage, 'audit', 'run.py'))]);
    expect(await realpath(result!.readRoot)).toBe(await realpath(join(storage, 'audit')));
  } finally {
    if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
    else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
    await rm(directory, { recursive: true, force: true });
  }
});
