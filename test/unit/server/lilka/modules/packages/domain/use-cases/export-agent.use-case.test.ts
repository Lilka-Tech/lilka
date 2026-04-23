import { describe, expect, it } from 'bun:test';
import type { LilkaPackage } from '@/server/lilka/packages/domain/types/package.types';
import { ExportAgentUseCase } from '@/server/lilka/packages/domain/use-cases/export-agent.use-case';

const loggerMock = { setContext: () => {}, info: () => {}, error: () => {} } as any;

function makePackage(): LilkaPackage {
  return {
    manifestVersion: '1.0',
    semver: '1.0.0',
    entrypoint: { kind: 'agent', name: 'Agent A' },
    type: 'agent',
    exportedAt: new Date(),
    agent: {
      name: 'Agent A',
      description: 'An agent',
      systemPrompt: 'You help',
      temperature: 0.7,
      maxTokens: null,
      topP: null,
      presencePenalty: null,
      frequencyPenalty: null,
      modelRef: { providerName: 'openai', modelName: 'gpt-4o' },
      toolRefs: [],
      skillRefs: [],
    },
    agents: [],
    skills: [],
    commands: [],
  } as unknown as LilkaPackage;
}

function makeBuilder(overrides?: { throwOnId?: string }): any {
  return {
    buildAgencyPackage: async () => makePackage(),
    buildAgentPackage: async (id: string, _semver: string) => {
      if (overrides?.throwOnId && id === overrides.throwOnId) throw new Error(`Agent '${id}' not found`);
      return makePackage();
    },
    buildSkillPackage: async () => makePackage(),
  };
}

describe('ExportAgentUseCase', () => {
  it('delegates to the package builder', async () => {
    const useCase = new ExportAgentUseCase(loggerMock, makeBuilder());

    const result = await useCase.execute('agent-1');

    expect(result.type).toBe('agent');
    expect(result.agent).toBeDefined();
    expect(result.agent!.name).toBe('Agent A');
    expect(result.agents).toHaveLength(0);
  });

  it('propagates builder errors', async () => {
    const useCase = new ExportAgentUseCase(loggerMock, makeBuilder({ throwOnId: 'nonexistent' }));

    expect(useCase.execute('nonexistent')).rejects.toThrow();
  });
});
