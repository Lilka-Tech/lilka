import { describe, expect, test } from 'bun:test';
import type {
  DecisionClientContract,
  ExplorationDecisionModelDescriptor,
  ExplorationDecisionQuestion,
} from '@/server/lilka/exploration/domain/contracts/decision-client.contract';
import type { ExplorationRuntimeContext, ExplorationToolDefinition } from '@/server/lilka/exploration/domain/contracts/exploration-pack.contract';
import { EntityPool } from '@/server/lilka/exploration/domain/services/entity-pool.service';
import { MAX_WIRE_CHOICE_OPTIONS, ParameterSpaceCompiler } from '@/server/lilka/exploration/domain/services/parameter-space.compiler';
import { DEFAULT_EXPLORATION_BUDGET } from '@/server/shared/types/decision-exploration';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';

const fakeModel: ExplorationDecisionModelDescriptor = {
  id: 'jev-1',
  name: 'jev-latest',
  providerName: 'typesafe',
  baseUrl: 'https://api.typesafe.ai/v1',
  contextWindow: 1_000_000,
};

function makeCtx(pool: EntityPool): ExplorationRuntimeContext {
  return {
    objective: 'Find checkout timeout bug',
    workspaceRoot: '/repo',
    projectId: null,
    permittedMcpNames: [],
    entityPool: pool,
    catalogs: new Map(),
    budget: DEFAULT_EXPLORATION_BUDGET,
    beamWidth: 3,
  };
}

describe('ParameterSpaceCompiler', () => {
  test('compiles factorized parameters and evaluates composed_query + boolean_noul + beam', async () => {
    const compiler = new ParameterSpaceCompiler();
    const pool = new EntityPool();
    pool.add('service', 'checkout-api', { pinned: true });
    pool.add('service', 'billing-api');
    const ctx = makeCtx(pool);

    const tool: ExplorationToolDefinition = {
      id: 'dd_search_logs',
      pack: 'mcp:datadog',
      domain: 'mcp',
      role: 'probe',
      readOnly: true,
      description: 'Search logs',
      parameters: [
        {
          name: 'service',
          prompt: 'Select service',
          required: true,
          source: { kind: 'entity_pool', entityKinds: ['service'] },
          beam: { maxFanOut: 2, minProbability: 0.2 },
        },
        {
          name: 'includeStack',
          prompt: 'Include stack?',
          required: false,
          source: { kind: 'boolean_noul', trueLabel: 'Yes', falseLabel: 'No' },
        },
        {
          name: 'limit',
          prompt: 'Limit',
          required: true,
          source: {
            kind: 'discrete_buckets',
            buckets: [
              { label: '10', value: 10 },
              { label: '25', value: 25 },
            ],
          },
        },
        {
          name: 'query',
          prompt: 'Compiled query',
          required: true,
          source: {
            kind: 'composed_query',
            build: (args) => `service:${String(args.service)} status:error`,
          },
        },
      ],
      execute: async () => ({ summary: '', excerpt: '' }),
    };

    const dummyClient: DecisionClientContract = {
      askMany: async () => ({ answers: {}, durationMs: 1 }),
    };

    const result = await compiler.compileParameters({
      tool,
      ctx,
      state: {},
      model: fakeModel,
      decisionClient: dummyClient,
      remainingProviderCalls: 10,
    });

    expect(result.shardCallsUsed).toBe(0);
    expect(result.questions).toHaveLength(3); // service (choice), includeStack (noul), limit (choice); query is composed

    const assignments = compiler.materializeArguments(
      result.compiled,
      {
        'param:service': { kind: 'choice', selectedId: 'o:0', confidence: 0.65, probabilities: { 'o:0': 0.65, 'o:1': 0.35 } },
        'param:includeStack': { kind: 'noul', probabilityTrue: 0.85 },
        'param:limit': { kind: 'choice', selectedId: 'o:1', confidence: 0.8, probabilities: { 'o:0': 0.2, 'o:1': 0.8 } },
      },
      ctx,
    );

    expect(assignments).toHaveLength(2);
    expect(assignments[0]?.args).toEqual({
      service: 'checkout-api',
      includeStack: true,
      limit: 25,
      query: 'service:checkout-api status:error',
    });
    expect(assignments[1]?.args).toEqual({
      service: 'billing-api',
      includeStack: true,
      limit: 25,
      query: 'service:billing-api status:error',
    });
  });

  test('shards >255 options across parallel tournament calls and preserves target finalist', async () => {
    const compiler = new ParameterSpaceCompiler();
    const pool = new EntityPool();
    for (let i = 0; i < 620; i += 1) {
      pool.add('dir', `packages/mod-${String(i).padStart(3, '0')}`);
    }
    const ctx = makeCtx(pool);

    const tool: ExplorationToolDefinition = {
      id: 'fs_expand_dirs',
      pack: 'filesystem',
      domain: 'filesystem',
      role: 'probe',
      readOnly: true,
      description: 'Expand dirs',
      parameters: [
        {
          name: 'dir',
          prompt: 'Choose directory',
          required: true,
          source: { kind: 'entity_pool', entityKinds: ['dir'], maxOptions: 700 },
        },
      ],
      execute: async () => ({ summary: '', excerpt: '' }),
    };

    const seenQuestions: ExplorationDecisionQuestion[] = [];
    const shardClient: DecisionClientContract = {
      askMany: async ({ questions }) => {
        seenQuestions.push(...questions);
        const answers: Record<string, DecisionAnswer> = {};
        for (const q of questions) {
          if (q.kind !== 'choice') continue;
          expect(q.options.length).toBeLessThanOrEqual(MAX_WIRE_CHOICE_OPTIONS);
          const targetOpt = q.options.find((opt) => opt.description.includes('mod-512'));
          const chosen = targetOpt ?? q.options[0];
          const probs: Record<string, number> = {};
          for (const opt of q.options) probs[opt.id] = opt.id === chosen.id ? 0.9 : 0.001;
          answers[q.id] = { kind: 'choice', selectedId: chosen.id, confidence: 0.9, probabilities: probs };
        }
        return { answers, durationMs: 2 };
      },
    };

    expect(compiler.fitsSingleCall(tool, ctx)).toBe(false);

    const compiled = await compiler.compileParameters({
      tool,
      ctx,
      state: { objective: 'Find mod-512' },
      model: fakeModel,
      decisionClient: shardClient,
      remainingProviderCalls: 10,
    });

    expect(compiled.totalShards).toBe(3);
    expect(compiled.shardCallsUsed).toBe(3);
    expect(seenQuestions).toHaveLength(3);

    const finalChoice = compiled.questions[0];
    expect(finalChoice?.kind).toBe('choice');
    if (finalChoice?.kind === 'choice') {
      expect(finalChoice.options.length).toBeLessThanOrEqual(MAX_WIRE_CHOICE_OPTIONS);
      expect(finalChoice.options.some((opt) => opt.description.includes('mod-512'))).toBe(true);
    }
  });
});
