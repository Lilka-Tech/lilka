import { describe, expect, it } from 'bun:test';
import { SkillRepository } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillRepository', () => {
  it('finds all skills', async () => {
    let called = false;

    const repo = new SkillRepository(
      createPinoLoggerMock() as any,
      {
        find: async () => {
          called = true;
          return [];
        },
        findOne: async () => null,
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      {
        find: async () => [],
      } as any,
    );

    await repo.findAll();
    expect(called).toBe(true);
  });

  it('finds skill by name', async () => {
    let capturedWhere: any;

    const repo = new SkillRepository(
      createPinoLoggerMock() as any,
      {
        find: async () => [],
        findOne: async (args: any) => {
          capturedWhere = args;
          return null;
        },
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      {
        find: async () => [],
      } as any,
    );

    await repo.findByName('test-skill');
    expect(capturedWhere.where.name).toBe('test-skill');
  });

  it('does not hydrate operating-system metadata files', async () => {
    const repo = new SkillRepository(
      createPinoLoggerMock() as any,
      {
        find: async () => [],
        findOne: async () => ({ id: 'skill-1', name: 'Skill', description: 'Desc' }),
        create: (data: any) => data,
        save: async (data: any) => data,
        update: async () => {},
        delete: async () => ({ affected: 0 }),
      } as any,
      {
        find: async () => [
          { id: 'file-1', path: 'SKILL.md', content: '# Skill' },
          { id: 'file-2', path: '.DS_Store', content: 'metadata' },
        ],
      } as any,
    );

    const skill = await repo.findByName('test-skill');

    expect(skill?.files.map((file) => file.path)).toEqual(['SKILL.md']);
  });
});
