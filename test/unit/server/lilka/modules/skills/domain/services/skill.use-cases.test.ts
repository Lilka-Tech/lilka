import { describe, expect, it } from 'bun:test';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const makeLogger = () => createPinoLoggerMock() as any;

describe('QuerySkillsUseCase', () => {
  it('delegates execute to repository', async () => {
    const skills = [{ id: '1', name: 'Test' }] as any[];

    const useCase = new QuerySkillsUseCase(makeLogger(), {
      findAll: async () => skills,
    } as any);

    const result = await useCase.execute();
    expect(result).toEqual(skills);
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
