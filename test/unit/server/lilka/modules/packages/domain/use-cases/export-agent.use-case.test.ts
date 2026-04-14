import { describe, expect, it } from 'bun:test';
import { ExportAgentUseCase } from '@/server/lilka/packages/domain/use-cases/export-agent.use-case';
import { AgentPackageMapper } from '@/server/lilka/packages/outbound/mappers/agent-package.mapper';
import { SkillPackageMapper } from '@/server/lilka/packages/outbound/mappers/skill-package.mapper';

const loggerMock = { setContext: () => {}, info: () => {} } as any;

function makeStandaloneAgent() {
  return {
    id: 'agent-1',
    name: 'Agent A',
    description: 'An agent',
    systemPrompt: 'You help',
    temperature: 0.7,
    maxTokens: null,
    topP: null,
    presencePenalty: null,
    frequencyPenalty: null,
    model: { id: 'model-1', name: 'gpt-4o', provider: { id: 'p1', name: 'openai' } },
    toolPermissions: [],
    skills: [],
  };
}

function makeMockPackagesRepository() {
  return {
    findAgentForExport: async (id: string) => (id === 'agent-1' ? makeStandaloneAgent() : null),
    findCommandsByAgentNames: async (_names: string[]) => [],
  } as any;
}

const buildUseCase = (repo: any) =>
  new ExportAgentUseCase(loggerMock, repo, new AgentPackageMapper(), new SkillPackageMapper());

describe('ExportAgentUseCase', () => {
  it('exports a standalone agent', async () => {
    const useCase = buildUseCase(makeMockPackagesRepository());

    const result = await useCase.execute('agent-1');

    expect(result.type).toBe('agent');
    expect(result.agent).toBeDefined();
    expect(result.agent!.name).toBe('Agent A');
    expect(result.agents).toHaveLength(0);
  });

  it('throws on non-existent agent', async () => {
    const useCase = buildUseCase(makeMockPackagesRepository());

    expect(useCase.execute('nonexistent')).rejects.toThrow();
  });
});
