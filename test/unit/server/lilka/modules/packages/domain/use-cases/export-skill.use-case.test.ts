import { describe, expect, it } from 'bun:test';
import { ExportSkillUseCase } from '@/server/lilka/packages/domain/use-cases/export-skill.use-case';
import { SkillPackageMapper } from '@/server/lilka/packages/outbound/mappers/skill-package.mapper';

const loggerMock = { setContext: () => {}, info: () => {} } as any;

function makeStandaloneSkill() {
  return {
    id: 'skill-1',
    name: 'Coding',
    description: 'Code skill',
    group: null,
    files: [{ id: 'f1', path: 'SKILL.md', content: '# Coding' }],
  };
}

function makeMockPackagesRepository() {
  return {
    findSkillForExport: async (id: string) => (id === 'skill-1' ? makeStandaloneSkill() : null),
  } as any;
}

const buildUseCase = (repo: any) =>
  new ExportSkillUseCase(loggerMock, repo, new SkillPackageMapper());

describe('ExportSkillUseCase', () => {
  it('exports a standalone skill', async () => {
    const useCase = buildUseCase(makeMockPackagesRepository());

    const result = await useCase.execute('skill-1');

    expect(result.type).toBe('skill');
    expect(result.skill).toBeDefined();
    expect(result.skill!.name).toBe('Coding');
    expect(result.skill!.files).toHaveLength(1);
  });

  it('throws on non-existent skill', async () => {
    const useCase = buildUseCase(makeMockPackagesRepository());

    expect(useCase.execute('nonexistent')).rejects.toThrow();
  });
});
