import { afterEach, describe, expect, it } from 'bun:test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveSkillStorageRoot } from '@/server/lilka/skills/domain/services/skill-storage-root';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

let tmpDir: string | null = null;

describe('SkillFilesystemAdapter', () => {
  afterEach(async () => {
    if (!tmpDir) return;
    await fs.rm(tmpDir, { recursive: true, force: true });
    tmpDir = null;
  });

  it('reuses identical packages, replaces changed or extra files, and rejects symlinks', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-identical-'));
    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    Object.defineProperty(adapter, 'skillsDir', { value: tmpDir });
    const files = [
      { path: 'SKILL.md', content: '# Skill' },
      { path: 'nested/rule.md', content: 'rule' },
    ];
    await adapter.syncSkillToFilesystem('Same', files);
    const target = path.join(tmpDir, 'Same/SKILL.md');
    const original = await fs.stat(target);
    await adapter.syncSkillToFilesystem('Same', [...files].reverse(), { reuseIdentical: true });
    expect((await fs.stat(target)).ino).toBe(original.ino);
    await fs.writeFile(path.join(tmpDir, 'Same/extra.txt'), 'obsolete');
    await adapter.syncSkillToFilesystem('Same', files, { reuseIdentical: true });
    expect(await fs.readdir(path.join(tmpDir, 'Same'))).toEqual(['SKILL.md', 'nested']);
    await adapter.syncSkillToFilesystem('Same', [{ path: 'SKILL.md', content: 'changed' }], { reuseIdentical: true });
    expect(await fs.readFile(target, 'utf8')).toBe('changed');
    await fs.symlink(target, path.join(tmpDir, 'Same/link'));
    await expect(adapter.syncSkillToFilesystem('Same', [{ path: 'SKILL.md', content: 'changed' }], { reuseIdentical: true })).rejects.toThrow('symbolic links');
    expect(await fs.readFile(target, 'utf8')).toBe('changed');
  });

  it('resolves global skills under ~/.agents/skills even when LILKA_DATA_DIR is set, and isolates tests via LILKA_AGENTS_HOME', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-runtime-'));
    expect(resolveSkillStorageRoot({})).toBe(path.join(os.homedir(), '.agents', 'skills'));
    expect(resolveSkillStorageRoot({ NODE_ENV: 'DEV', LILKA_DATA_DIR: tmpDir })).toBe(path.join(os.homedir(), '.agents', 'skills'));
    expect(resolveSkillStorageRoot({ LILKA_AGENTS_HOME: tmpDir })).toBe(path.join(tmpDir, 'skills'));
    expect(resolveSkillStorageRoot({ NODE_ENV: 'test', LILKA_DATA_DIR: tmpDir })).toBe(path.join(tmpDir, 'skills'));
    expect(() => resolveSkillStorageRoot({ NODE_ENV: 'test' })).toThrow('SKILL_STORAGE_ROOT_REQUIRES_LILKA_AGENTS_HOME_IN_TEST');
    const before = process.env.LILKA_AGENTS_HOME;
    let adapter: SkillFilesystemAdapter;
    try {
      process.env.LILKA_AGENTS_HOME = tmpDir;
      adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    } finally {
      if (before === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = before;
    }
    await adapter!.syncSkillToFilesystem('isolated', [{ path: 'SKILL.md', content: '# Isolated' }]);
    expect(await fs.readFile(path.join(tmpDir, 'skills/isolated/SKILL.md'), 'utf8')).toBe('# Isolated');
  });

  it('does not read operating-system metadata as skill files', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-files-'));
    await fs.mkdir(path.join(tmpDir, 'rules'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '__MACOSX'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'SKILL.md'), '# Skill');
    await fs.writeFile(path.join(tmpDir, '.DS_Store'), 'metadata');
    await fs.writeFile(path.join(tmpDir, 'rules', 'api.md'), '# Rule');
    await fs.writeFile(path.join(tmpDir, 'rules', '._api.md'), 'metadata');
    await fs.writeFile(path.join(tmpDir, '__MACOSX', 'resource'), 'metadata');

    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    const files = await adapter.readSkillDirectory(tmpDir);

    expect(files.map((file) => file.path).sort()).toEqual(['SKILL.md', 'rules/api.md']);
  });

  it('rejects escaping skill names before removing any directory', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-boundary-'));
    const root = path.join(tmpDir, 'skills');
    const victim = path.join(tmpDir, 'victim');
    await fs.mkdir(root);
    await fs.mkdir(victim);
    await fs.writeFile(path.join(victim, 'keep.txt'), 'preserved');
    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    Object.defineProperty(adapter, 'skillsDir', { value: root });
    let rejected = false;
    try {
      await adapter.syncSkillToFilesystem('../victim', [{ path: 'SKILL.md', content: 'replacement' }]);
    } catch {
      rejected = true;
    }
    expect(rejected).toBe(true);
    expect(await fs.readFile(path.join(victim, 'keep.txt'), 'utf8')).toBe('preserved');
  });

  it('validates every file before replacing a skill directory', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-preflight-'));
    const root = path.join(tmpDir, 'skills');
    await fs.mkdir(path.join(root, 'Existing'), { recursive: true });
    await fs.writeFile(path.join(root, 'Existing', 'SKILL.md'), 'original');
    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    Object.defineProperty(adapter, 'skillsDir', { value: root });
    await expect(
      adapter.syncSkillToFilesystem('Existing', [
        { path: 'SKILL.md', content: 'partial' },
        { path: '../escape', content: 'invalid' },
      ]),
    ).rejects.toThrow();
    expect(await fs.readFile(path.join(root, 'Existing', 'SKILL.md'), 'utf8')).toBe('original');
  });

  it.each(['rename', 'delete', 'replace'])('restores the directory when %s database commit fails', async (mode) => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-rollback-'));
    const root = path.join(tmpDir, 'skills');
    await fs.mkdir(path.join(root, 'Original'), { recursive: true });
    await fs.writeFile(path.join(root, 'Original', 'SKILL.md'), 'original');
    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    Object.defineProperty(adapter, 'skillsDir', { value: root });
    await expect(
      adapter.changeSkillDirectory(
        {
          previousName: 'Original',
          nextName: mode === 'delete' ? null : mode === 'rename' ? 'Renamed' : 'Original',
          files: [{ path: 'SKILL.md', content: 'new' }],
        },
        async () => {
          throw new Error('database commit failed');
        },
      ),
    ).rejects.toThrow('database commit failed');
    expect(await fs.readFile(path.join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('original');
    expect(await fs.readdir(root)).toEqual(['Original']);
  });

  it('publishes a rename only after staging and preserves a conflicting target', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-rename-'));
    const root = path.join(tmpDir, 'skills');
    await fs.mkdir(path.join(root, 'Original'), { recursive: true });
    await fs.writeFile(path.join(root, 'Original', 'SKILL.md'), 'original');
    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    Object.defineProperty(adapter, 'skillsDir', { value: root });
    const result = await adapter.changeSkillDirectory(
      { previousName: 'Original', nextName: 'Renamed', files: [{ path: 'SKILL.md', content: 'preserved prompt' }] },
      async () => {
        expect(await fs.readFile(path.join(root, 'Renamed', 'SKILL.md'), 'utf8')).toBe('preserved prompt');
        return 'committed';
      },
    );
    expect(result).toBe('committed');
    expect(await fs.readdir(root)).toEqual(['Renamed']);
    await expect(
      adapter.changeSkillDirectory({ nextName: 'Renamed', files: [] }, async () => {
        throw new Error('must not commit');
      }),
    ).rejects.toThrow('destino');
    expect(await fs.readFile(path.join(root, 'Renamed', 'SKILL.md'), 'utf8')).toBe('preserved prompt');
  });

  it('serializes concurrent writes so rollback cannot erase a later change', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-concurrent-'));
    const root = path.join(tmpDir, 'skills');
    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    Object.defineProperty(adapter, 'skillsDir', { value: root });
    await adapter.syncSkillToFilesystem('Original', [{ path: 'SKILL.md', content: 'original' }]);
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    const failed = adapter
      .changeSkillDirectory({ previousName: 'Original', nextName: 'Original', files: [{ path: 'SKILL.md', content: 'first' }] }, async () => {
        started();
        await gate;
        throw new Error('first failed');
      })
      .catch((error) => error);
    await entered;
    const second = adapter.syncSkillToFilesystem('Original', [{ path: 'SKILL.md', content: 'second' }]);
    release();
    expect((await failed).message).toBe('first failed');
    await second;
    expect(await fs.readFile(path.join(root, 'Original', 'SKILL.md'), 'utf8')).toBe('second');
    expect(await fs.readdir(root)).toEqual(['Original']);
  });

  it('retains the backup and diagnosis when restoring the old directory also fails', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-recovery-'));
    await fs.mkdir(path.join(tmpDir, 'Original'));
    await fs.writeFile(path.join(tmpDir, 'Original', 'SKILL.md'), 'preserved original');
    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    Object.defineProperty(adapter, 'skillsDir', { value: tmpDir });
    await expect(
      adapter.changeSkillDirectory({ previousName: 'Original', nextName: 'Renamed', files: [{ path: 'SKILL.md', content: 'new' }] }, async () => {
        await fs.mkdir(path.join(tmpDir!, 'Original'));
        await fs.writeFile(path.join(tmpDir!, 'Original', 'foreign.txt'), 'concurrent file');
        throw new Error('commit failed');
      }),
    ).rejects.toThrow('preserved backup');
    const backup = (await fs.readdir(tmpDir)).find((name) => name.startsWith('.lilka-skill-'))!;
    expect(backup).toBeDefined();
    expect(await fs.readFile(path.join(tmpDir, backup, 'previous', 'SKILL.md'), 'utf8')).toBe('preserved original');
    expect(await fs.readFile(path.join(tmpDir, 'Original', 'foreign.txt'), 'utf8')).toBe('concurrent file');
  });

  it('resolves broken symlinks in skillsDir when syncing a skill', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-skill-symlink-'));
    const fakeSkillsDir = path.join(tmpDir, 'skills-symlink');
    const fakeTargetDir = path.join(tmpDir, 'skills-target');

    await fs.symlink(fakeTargetDir, fakeSkillsDir);

    const adapter = new SkillFilesystemAdapter(createPinoLoggerMock() as any);
    Object.defineProperty(adapter, 'skillsDir', {
      value: fakeSkillsDir,
      writable: true,
    });

    const files = [{ path: 'SKILL.md', content: '# My Test Skill' }];
    await adapter.syncSkillToFilesystem('TestSkill', files);

    const targetFile = path.join(fakeTargetDir, 'TestSkill', 'SKILL.md');
    const content = await fs.readFile(targetFile, 'utf-8');
    expect(content).toBe('# My Test Skill');
  });
});
