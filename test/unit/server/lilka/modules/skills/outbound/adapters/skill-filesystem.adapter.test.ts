import { afterEach, describe, expect, it } from 'bun:test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

let tmpDir: string | null = null;

describe('SkillFilesystemAdapter', () => {
  afterEach(async () => {
    if (!tmpDir) return;
    await fs.rm(tmpDir, { recursive: true, force: true });
    tmpDir = null;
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
