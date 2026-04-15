import { describe, expect, it } from 'bun:test';
import { SkillRepositoryService } from '@/server/lilka/skills/domain/repositories/skill.repository';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('SkillRepositoryService', () => {
  it('finds all skills', async () => {
    let called = false;

    const repo = new SkillRepositoryService(createPinoLoggerMock() as any, {
      find: async () => {
        called = true;
        return [];
      },
      findOne: async () => null,
      create: (data: any) => data,
      save: async (data: any) => data,
      update: async () => {},
      delete: async () => ({ affected: 0 }),
    } as any);

    await repo.findAll();
    expect(called).toBe(true);
  });

  it('finds skill by name', async () => {
    let capturedWhere: any;

    const repo = new SkillRepositoryService(createPinoLoggerMock() as any, {
      find: async () => [],
      findOne: async (args: any) => {
        capturedWhere = args;
        return null;
      },
      create: (data: any) => data,
      save: async (data: any) => data,
      update: async () => {},
      delete: async () => ({ affected: 0 }),
    } as any);

    await repo.findByName('test-skill');
    expect(capturedWhere.where.name).toBe('test-skill');
  });
});
