import { describe, expect, it } from 'bun:test';
import type { LilkaPackage } from '@/server/lilka/packages/domain/types/package.types';
import { ExportSkillUseCase } from '@/server/lilka/packages/domain/use-cases/export-skill.use-case';

const loggerMock = { setContext: () => {}, info: () => {}, error: () => {} } as any;

function makePackage(): LilkaPackage {
  return {
    manifestVersion: '1.0',
    semver: '1.0.0',
    entrypoint: { kind: 'skill', name: 'Coding' },
    type: 'skill',
    exportedAt: new Date(),
    skill: {
      name: 'Coding',
      description: 'Code skill',
      groupName: null,
      files: [{ path: 'SKILL.md', content: '# Coding' }],
    },
    agents: [],
    skills: [],
    commands: [],
  } as unknown as LilkaPackage;
}

function makeBuilder(overrides?: { throwOnId?: string }): any {
  return {
    buildAgencyPackage: async () => makePackage(),
    buildAgentPackage: async () => makePackage(),
    buildSkillPackage: async (id: string, _semver: string) => {
      if (overrides?.throwOnId && id === overrides.throwOnId) throw new Error(`Skill '${id}' not found`);
      return makePackage();
    },
  };
}

describe('ExportSkillUseCase', () => {
  it('delegates to the package builder', async () => {
    const useCase = new ExportSkillUseCase(loggerMock, makeBuilder());

    const result = await useCase.execute('skill-1');

    expect(result.type).toBe('skill');
    expect(result.skill).toBeDefined();
    expect(result.skill!.name).toBe('Coding');
    expect(result.skill!.files).toHaveLength(1);
  });

  it('propagates builder errors', async () => {
    const useCase = new ExportSkillUseCase(loggerMock, makeBuilder({ throwOnId: 'nonexistent' }));

    expect(useCase.execute('nonexistent')).rejects.toThrow();
  });
});
