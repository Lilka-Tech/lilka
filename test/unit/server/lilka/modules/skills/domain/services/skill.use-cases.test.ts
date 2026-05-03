import { describe, expect, it } from 'bun:test';
import { SkillValidatorService } from '@/server/lilka/skills/domain/services/skill-validator.service';
import { QuerySkillByNameUseCase } from '@/server/lilka/skills/domain/use-cases/query-skill-by-name.use-case';
import { QuerySkillsUseCase } from '@/server/lilka/skills/domain/use-cases/query-skills.use-case';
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
