import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AgentLilkaFreeDefaultService } from '@/server/lilka/agents/domain/services/agent-lilka-free-default.service';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { ExplorationRunnerService } from '@/server/lilka/exploration/application/services/exploration-runner.service';
import { parseAgentMarkdown } from '@/server/shared/dotagents';
import { AgentCognitiveKind, isSystemOneCognitiveKind } from '@/server/shared/enums/agents/agent-cognitive-kind.enum';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { PortableAgentCodec } from '@/server/shared/portable/portable-resource.codecs';

const choiceModel = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'jev-latest',
  interactionKind: 'choice' as const,
  contextWindow: 16_000,
  provider: { name: 'typesafe', baseUrl: 'https://api.typesafe.ai/v1', apiKey: 'test-key' },
};

const generativeModel = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'gpt-5',
  interactionKind: 'generative' as const,
  contextWindow: 128_000,
  provider: { name: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'test-key' },
};

describe('System 1 / System 2 explicit separation', () => {
  it('parses all 3 built-in System 1 project agents with cognitive_kind and exploration config', () => {
    const expected = [
      { slug: 'code-explorer-system-1', strategy: 'choice', domains: ['filesystem', 'code'] },
      { slug: 'bug-review-scout-system-1', strategy: 'score_batch', domains: ['filesystem', 'code', 'git_review'] },
      { slug: 'observability-mcp-explorer-system-1', strategy: 'noul_batch', domains: ['mcp', 'code'] },
    ];
    for (const item of expected) {
      const source = readFileSync(resolve(`.agents/agents/${item.slug}/agent.md`), 'utf8');
      const dotDoc = parseAgentMarkdown(source);
      expect(dotDoc.frontmatter.cognitive_kind).toBe(AgentCognitiveKind.SYSTEM_1);

      const portable = PortableAgentCodec.parse(source);
      expect(portable.config.cognitiveKind).toBe(AgentCognitiveKind.SYSTEM_1);
      expect(portable.config.explorationConfig?.selectionStrategy).toBe(item.strategy);
      expect(portable.config.explorationConfig?.enabledDomains).toEqual(item.domains);

      const roundTripped = PortableAgentCodec.parse(PortableAgentCodec.serialize(portable));
      expect(roundTripped.config.cognitiveKind).toBe(AgentCognitiveKind.SYSTEM_1);
      expect(roundTripped.config.explorationConfig).toEqual(portable.config.explorationConfig);
    }
  });

  it('resolves isSystemOneCognitiveKind from explicit cognitiveKind first', () => {
    expect(isSystemOneCognitiveKind({ cognitiveKind: 'system1', model: null })).toBe(true);
    expect(isSystemOneCognitiveKind({ cognitiveKind: 'system2', model: { interactionKind: 'choice' } })).toBe(false);
    expect(isSystemOneCognitiveKind({ cognitiveKind: undefined, model: { interactionKind: 'choice' }, executionSequence: [] })).toBe(true);
  });

  it('omits System 2 sections when serializing a System 1 portable agent', () => {
    const serialized = PortableAgentCodec.serialize({
      metadata: { id: 'a1', name: 'Scout', description: 'Pure S1', enabled: true },
      systemPrompt: 'Focus on auth bugs.',
      config: {
        backendRequirements: [],
        modelRequirements: [],
        skillRefs: ['skill:1'],
        mcpRefs: ['mcp:datadog'],
        toolRefs: ['tool:builtin/run_shell'],
        skillUseMode: 'progressive',
        mcpUseMode: 'progressive',
        toolUseMode: 'progressive',
        toolExecutionMode: 'sync',
        cognitiveKind: AgentCognitiveKind.SYSTEM_1,
        explorationConfig: { enabledDomains: ['mcp'], beamWidth: 2, maxSteps: 8, selectionStrategy: 'noul_batch' },
        executionSequence: [],
        hookPack: 'lilka-hooks',
        supportModel: 'openai/gpt-4o-mini',
        capabilityModels: { support: 'openai/gpt-4o-mini' },
        generation: { temperature: 0.7 },
      },
    });
    expect(serialized).toContain('cognitive_kind: system1');
    expect(serialized).toContain('selection_strategy: noul_batch');
    expect(serialized).toContain('mcp:datadog');
    expect(serialized).not.toContain('parameters:');
    expect(serialized).not.toContain('tools:');
    expect(serialized).not.toContain('skills:');
    expect(serialized).not.toContain('hook_pack:');
    expect(serialized).not.toContain('capability_models:');
  });

  it('enforces backend compatibility and resets System 2 fields in CreateAgentUseCase & UpdateAgentUseCase', async () => {
    const createdRows: Array<Record<string, unknown>> = [];
    const updatedRows: Array<Record<string, unknown>> = [];
    const fakeRepo = {
      findAllAgents: async () => [],
      findByProjectId: async () => [],
      findAgentById: async () => ({
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Writer',
        type: AgentType.INTERNAL,
        cognitiveKind: AgentCognitiveKind.SYSTEM_2,
        scopeProjectId: null,
        executionSequence: [{ type: 'model', id: generativeModel.id }],
        model: generativeModel,
      }),
      createAgent: async (row: Record<string, unknown>) => {
        createdRows.push(row);
        return { id: '33333333-3333-4333-8333-333333333333', ...row };
      },
      updateAgent: async (_id: string, row: Record<string, unknown>) => {
        updatedRows.push(row);
        return { id: '33333333-3333-4333-8333-333333333333', ...row };
      },
    };
    const fakeModels = {
      findById: async (id: string) => (id === choiceModel.id ? choiceModel : id === generativeModel.id ? generativeModel : null),
      findAll: async () => [choiceModel, generativeModel],
    };
    const logger = { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined } as any;
    const capPerms = { assertSelectable: async () => undefined } as any;

    const createUseCase = new CreateAgentUseCase(
      logger,
      fakeRepo as any,
      capPerms,
      undefined,
      undefined,
      new AgentLilkaFreeDefaultService(fakeModels as any),
      undefined,
      fakeModels as any,
    );

    const createdS1 = await createUseCase.execute({
      name: 'My S1 Scout',
      cognitiveKind: AgentCognitiveKind.SYSTEM_1,
      executionSequence: [],
      temperature: 0.9,
      injectSkillMarkdown: true,
    });
    expect(createdS1.cognitiveKind).toBe(AgentCognitiveKind.SYSTEM_1);
    expect(createdRows[0]?.temperature).toBeNull();
    expect(createdRows[0]?.injectSkillMarkdown).toBe(false);
    expect(createdRows[0]?.executionSequence).toEqual([]);

    await expect(
      createUseCase.execute({
        name: 'Bad S1',
        cognitiveKind: AgentCognitiveKind.SYSTEM_1,
        executionSequence: [{ type: 'model', id: generativeModel.id as any }],
      }),
    ).rejects.toThrow(/choice/i);

    await expect(
      createUseCase.execute({
        name: 'Bad S1 ACP',
        cognitiveKind: AgentCognitiveKind.SYSTEM_1,
        executionSequence: [{ type: 'acp', id: '44444444-4444-4444-8444-444444444444' as any }],
      }),
    ).rejects.toThrow(/ACP/i);

    const updateUseCase = new UpdateAgentUseCase(logger, fakeRepo as any, capPerms, undefined, undefined, fakeModels as any);
    await updateUseCase.execute('33333333-3333-4333-8333-333333333333' as any, { cognitiveKind: AgentCognitiveKind.SYSTEM_1 });
    expect(updatedRows[0]?.cognitiveKind).toBe(AgentCognitiveKind.SYSTEM_1);
    expect(updatedRows[0]?.executionSequence).toEqual([]);
    expect(updatedRows[0]?.temperature).toBeNull();
    expect(updatedRows[0]?.capabilityModels).toBeNull();
    expect(updatedRows[0]?.injectKnowledgeContext).toBe(false);

    await expect(
      updateUseCase.execute('33333333-3333-4333-8333-333333333333' as any, {
        cognitiveKind: AgentCognitiveKind.SYSTEM_2,
        executionSequence: [{ type: 'model', id: choiceModel.id as any }],
      }),
    ).rejects.toThrow(/System 2/i);
  });

  it('cascades Console default Decisions slot ahead of project and catalog models in ExplorationRunnerService', async () => {
    const consoleDefaultModel = {
      ...choiceModel,
      id: '55555555-5555-4555-8555-555555555555',
      name: 'jev-console-default',
    };
    const runner = new ExplorationRunnerService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {
        findById: async (id: string) => (id === consoleDefaultModel.id ? consoleDefaultModel : null),
        findAll: async () => [choiceModel, consoleDefaultModel],
      } as any,
      undefined,
      undefined,
      {
        find: async () => [{ defaultCapabilityModels: { decisions: { modelId: consoleDefaultModel.id } } }],
      } as any,
    );

    const resolved = await runner.canResolveDecisionModel({ projectId: 'project-1' });
    expect(resolved?.id).toBe(consoleDefaultModel.id);
    expect(resolved?.name).toBe('jev-console-default');
  });
});
