import { describe, expect, it } from 'bun:test';
import type { LilkaPackage } from '@/server/lilka/packages/domain/types/package.types';
import { ExportAgencyUseCase } from '@/server/lilka/packages/domain/use-cases/export-agency.use-case';

const loggerMock = { setContext: () => {}, info: () => {}, error: () => {} } as any;

function makePackage(): LilkaPackage {
  return {
    manifestVersion: '1.0',
    semver: '1.0.0',
    entrypoint: { kind: 'flow', name: 'My Agency' },
    type: 'agency',
    exportedAt: new Date(),
    agency: {
      name: 'My Agency',
      description: 'A workflow',
      outputFormat: 'md',
      enableDirectChat: false,
      steps: [],
    },
    agents: [],
    skills: [],
    commands: [],
  } as unknown as LilkaPackage;
}

function makeBuilder(overrides?: { throwOnId?: string }): any {
  return {
    buildAgencyPackage: async (id: string, _semver: string) => {
      if (overrides?.throwOnId && id === overrides.throwOnId) throw new Error(`Agency '${id}' not found`);
      return makePackage();
    },
    buildAgentPackage: async () => makePackage(),
    buildSkillPackage: async () => makePackage(),
  };
}

describe('ExportAgencyUseCase', () => {
  it('delegates to the package builder', async () => {
    const useCase = new ExportAgencyUseCase(loggerMock, makeBuilder());

    const result = await useCase.execute('agency-1');

    expect(result.type).toBe('agency');
    expect(result.agency).toBeDefined();
    expect(result.agency!.name).toBe('My Agency');
  });

  it('forwards the provided semver to the builder', async () => {
    let capturedSemver: string | undefined;
    const builder = {
      buildAgencyPackage: async (_id: string, semver: string) => {
        capturedSemver = semver;
        return makePackage();
      },
      buildAgentPackage: async () => makePackage(),
      buildSkillPackage: async () => makePackage(),
    } as any;

    const useCase = new ExportAgencyUseCase(loggerMock, builder);
    await useCase.execute('agency-1', '2.3.4');

    expect(capturedSemver).toBe('2.3.4');
  });

  it('propagates builder errors', async () => {
    const useCase = new ExportAgencyUseCase(loggerMock, makeBuilder({ throwOnId: 'nonexistent' }));

    expect(useCase.execute('nonexistent')).rejects.toThrow();
  });
});
