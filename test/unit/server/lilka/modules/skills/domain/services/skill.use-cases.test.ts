import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SkillValidatorService } from '@/server/lilka/skills/domain/services/skill-validator.service';
import { DeleteSkillUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill.use-case';
import { DeleteSkillWithFileUseCase } from '@/server/lilka/skills/domain/use-cases/delete-skill-with-file.use-case';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { SkillFilesystemAdapter } from '@/server/lilka/skills/outbound/adapters/skill-filesystem.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;
const makeValidator = () => new SkillValidatorService();

describe('QuerySkillsUseCase', () => {
  it('delegates execute to repository and filters invalid skills by default', async () => {
    const skills = [
      { id: '1', name: 'ValidSkill', description: 'A legitimate skill description' },
      { id: '2', name: 'resssss', description: 'junk' },
      { id: '3', name: 'sk-ralph-loop=>', description: '>' },
    ] as any[];

    const useCase = new QuerySkillsUseCase(
      makeLogger(),
      {
        findAll: async () => skills,
      } as any,
      makeValidator(),
    );

    const [result, error] = await useCase.execute();
    expect(error).toBeNull();
    expect(result).toHaveLength(1);
    expect(result![0].name).toBe('ValidSkill');
  });

  it('returns all rows when includeInvalid is true', async () => {
    const skills = [
      { id: '1', name: 'ValidSkill', description: 'A legitimate skill description' },
      { id: '2', name: 'resssss', description: 'junk' },
    ] as any[];

    const useCase = new QuerySkillsUseCase(
      makeLogger(),
      {
        findAll: async () => skills,
      } as any,
      makeValidator(),
    );

    const [result, error2] = await useCase.execute({ includeInvalid: true });
    expect(error2).toBeNull();
    expect(result).toHaveLength(2);
  });
});

describe('QuerySkillByNameUseCase', () => {
  it('delegates execute to repository', async () => {
    const skill = { id: '1', name: 'Test' } as any;

    const useCase = new QuerySkillByNameUseCase(makeLogger(), {
      findByName: async () => skill,
    } as any);

    const result = await useCase.execute('Test');
    expect(result).toEqual(skill);
  });
});

describe('DeleteSkillWithFileUseCase', () => {
  it('preserves managed files when direct deletion of a plugin projection is denied', async () => {
    const root = mkdtempSync(join(tmpdir(), 'lilka-projected-skill-delete-'));
    try {
      const skill = { id: 'owned-skill', name: 'owned-plugin-skill', originCapabilityId: 'owned-component' };
      const folder = join(root, skill.name);
      mkdirSync(folder);
      writeFileSync(join(folder, 'SKILL.md'), 'PRESERVE_PLUGIN_SKILL');
      const filesystem = new SkillFilesystemAdapter(makeLogger());
      (filesystem as any).skillsDir = root;
      let deleted = false;
      const repository = {
        findById: async () => skill,
        delete: async () => {
          deleted = true;
        },
      } as any;
      const useCase = new DeleteSkillWithFileUseCase(
        makeLogger(),
        repository,
        { removeSkillDirectory: (name: string) => filesystem.removeSkillDirectory(name) } as any,
        new DeleteSkillUseCase(makeLogger(), repository, {} as never),
      );
      await expect(useCase.execute(skill.id)).rejects.toThrow('Plugin-projected skills are read-only');
      expect(deleted).toBe(false);
      expect(readFileSync(join(folder, 'SKILL.md'), 'utf8')).toBe('PRESERVE_PLUGIN_SKILL');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
