import { describe, expect, it } from 'bun:test';
import { SkillRepositoryAdapter } from '@/server/lilka/skills/outbound/adapters/skill.repository.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillRepositoryAdapter', () => {
  it('finds all skills', async () => {
    let called = false;

    const repo = new SkillRepositoryAdapter(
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

    const repo = new SkillRepositoryAdapter(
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
    const repo = new SkillRepositoryAdapter(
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
