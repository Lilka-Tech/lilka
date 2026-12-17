import { describe, expect, test } from 'bun:test';
import {
  DecisionClientContract,
  type ExplorationDecisionBatchResult,
  type ExplorationDecisionModelDescriptor,
  type ExplorationDecisionQuestion,
} from '@/server/lilka/exploration/domain/contracts/decision-client.contract';
import type { ExplorationPack, ExplorationToolDefinition } from '@/server/lilka/exploration/domain/contracts/exploration-pack.contract';
import type { McpFacetSourceContract, McpFacetToolDescriptor } from '@/server/lilka/exploration/domain/contracts/mcp-facet-source.contract';
import { canonicalizeExplorationArgs, normalizeFacetQueryString, normalizeRelativePathArg } from '@/server/lilka/exploration/domain/services/canonical-args';
import { DecisionExplorationEngineService } from '@/server/lilka/exploration/domain/services/decision-exploration-engine.service';
import { DossierBuilderService } from '@/server/lilka/exploration/domain/services/dossier-builder.service';
import { EntityPool } from '@/server/lilka/exploration/domain/services/entity-pool.service';
import { ExplorationStateBuilder } from '@/server/lilka/exploration/domain/services/exploration-state.builder';
import { McpFacetCompilerService } from '@/server/lilka/exploration/domain/services/mcp-facet-compiler.service';
import { ParameterSpaceCompiler } from '@/server/lilka/exploration/domain/services/parameter-space.compiler';
import { DecisionModelHttpAdapter } from '@/server/lilka/exploration/outbound/adapters/decision-model-http.adapter';
import { buildMcpExplorationPreview, classifyMcpToolReadOnly } from '@/server/shared/exploration/mcp-facet-preview';
import { DEFAULT_EXPLORATION_BUDGET } from '@/server/shared/types/decision-exploration';
import type { DecisionAnswer } from '@/server/shared/types/decision-graph';

const MODEL_SMALL: ExplorationDecisionModelDescriptor = {
  id: 'laya-local',
  name: 'laya-local',
  providerName: 'local-laya',
  baseUrl: 'http://127.0.0.1:8787',
  apiKey: 'local',
  contextWindow: 4096,
  wireFormat: 'typesafe-systemone',
};

describe('Phase 2 runtime robustness & calibration', () => {
  test('canonicalizeExplorationArgs enforces deterministic key order, coercion, and semantic dedup', () => {
    const a = canonicalizeExplorationArgs(
      { limit: '50', status: 'error', query: 'status:error service:checkout env:prod', env: 'all', path: './src/foo/' },
      {
        orderedKeys: ['path', 'status', 'env', 'query', 'limit'],
        ignoreForSemanticKey: ['limit'],
        omitStringValues: ['', 'all'],
        schemaProperties: { limit: { type: 'integer', minimum: 1, maximum: 50 } },
        normalizeValues: { path: normalizeRelativePathArg, query: normalizeFacetQueryString },
      },
    );
    const b = canonicalizeExplorationArgs(
      { query: 'env:prod service:checkout status:error', limit: 10, path: 'src/foo', status: 'error' },
      {
        orderedKeys: ['path', 'status', 'env', 'query', 'limit'],
        ignoreForSemanticKey: ['limit'],
        omitStringValues: ['', 'all'],
        schemaProperties: { limit: { type: 'integer', minimum: 1, maximum: 50 } },
        normalizeValues: { path: normalizeRelativePathArg, query: normalizeFacetQueryString },
      },
    );

    expect(Object.keys(a.args)).toEqual(['path', 'status', 'query', 'limit']);
    expect(a.args.limit).toBe(50);
    expect(a.args.path).toBe('src/foo');
    expect(a.args.env).toBeUndefined();
    expect(a.args.query).toBe('env:prod service:checkout status:error');
    expect(a.semanticKey).toBe(b.semanticKey);
  });

  test('DecisionModelHttpAdapter validates state tokens separately from wide option lists', async () => {
    const adapter = new DecisionModelHttpAdapter();
    let capturedBody: Record<string, unknown> | null = null;
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      async fetch(req) {
        capturedBody = (await req.json()) as Record<string, unknown>;
        return new Response(JSON.stringify({ answers: { q_files: { choice: 'o:0', confidence: 0.9 } } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const localModel: ExplorationDecisionModelDescriptor = {
      ...MODEL_SMALL,
      baseUrl: `http://127.0.0.1:${server.port}`,
    };

    try {
      const manyOptions = Array.from({ length: 220 }, (_, i) => ({
        id: `o:${i}`,
        description: `src/server/lilka/module_${i}/domain/services/very-long-service-name-${i}.ts — ${'x'.repeat(180)}`,
      }));
      const res = await adapter.askMany({
        model: localModel,
        state: { objective: 'Find auth bug', step: 0 },
        questions: [{ kind: 'choice', id: 'q_files', prompt: 'Pick file', options: manyOptions }],
      });

      expect(res.answers.q_files?.kind).toBe('choice');
      expect(capturedBody).not.toBeNull();

      // Oversized state MUST still trip DECISION_EXPLORATION_CONTEXT_BUDGET_EXCEEDED.
      await expect(
        adapter.askMany({
          model: localModel,
          state: { objective: 'x'.repeat(20_000) },
          questions: [{ kind: 'choice', id: 'q1', prompt: 'Pick', options: [{ id: 'o:0', description: 'A' }] }],
        }),
      ).rejects.toThrow('DECISION_EXPLORATION_CONTEXT_BUDGET_EXCEEDED');
    } finally {
      server.stop(true);
    }
  });

  test('ParameterSpaceCompiler supports hybrid (choice + score_batch beam), noul_batch, and score_batch strategies', async () => {
    const compiler = new ParameterSpaceCompiler();
    const tool: ExplorationToolDefinition = {
      id: 'dir_probe',
      pack: 'test',
      domain: 'filesystem',
      role: 'probe',
      readOnly: true,
      description: 'Inspect directories',
      parameters: [
        {
          name: 'dir',
          prompt: 'Choose directories',
          required: true,
          source: {
            kind: 'static_enum',
            options: [
              { key: 'mcps', value: 'mcps', label: 'mcps/' },
              { key: 'tools', value: 'tools', label: 'tools/' },
              { key: 'acps', value: 'acps', label: 'acps/' },
            ],
          },
          beam: { maxFanOut: 2, minProbability: 0.15 },
        },
        {
          name: 'depth',
          prompt: 'Choose depth',
          required: true,
          source: {
            kind: 'discrete_buckets',
            buckets: [
              { label: '1', value: 1 },
              { label: '2', value: 2 },
            ],
          },
        },
      ],
      execute: async () => ({ summary: 'ok', excerpt: '' }),
    };

    const ctx = {
      objective: 'Find MCP tools',
      workspaceRoot: '/tmp',
      projectId: null,
      permittedMcpNames: [],
      entityPool: new EntityPool(),
      catalogs: new Map(),
      budget: DEFAULT_EXPLORATION_BUDGET,
      beamWidth: 2,
    };

    const noopClient = new (class extends DecisionClientContract {
      async askMany(): Promise<ExplorationDecisionBatchResult> {
        return { answers: {}, durationMs: 1 };
      }
    })();

    const hybrid = await compiler.compileParameters({
      tool,
      ctx,
      state: {},
      model: MODEL_SMALL,
      decisionClient: noopClient,
      remainingProviderCalls: 10,
      selectionStrategy: 'hybrid',
    });

    // `dir` has beam.maxFanOut > 1 -> compiled as 3 score questions; `depth` stays single choice!
    expect(hybrid.questions.filter((q) => q.kind === 'score')).toHaveLength(3);
    expect(hybrid.questions.filter((q) => q.kind === 'choice')).toHaveLength(1);

    const materialized = compiler.materializeArguments(
      hybrid.compiled,
      {
        'param:dir:o:0': { kind: 'score', expected: 3.6, probabilities: {} },
        'param:dir:o:1': { kind: 'score', expected: 3.2, probabilities: {} },
        'param:dir:o:2': { kind: 'score', expected: 1.0, probabilities: {} },
        'param:depth': { kind: 'choice', selectedId: 'o:1', confidence: 0.9, probabilities: { 'o:1': 0.9 } },
      },
      ctx,
    );
    expect(materialized.map((m) => m.args)).toEqual([
      { dir: 'mcps', depth: 2 },
      { dir: 'tools', depth: 2 },
    ]);

    const noulBatch = await compiler.compileParameters({
      tool,
      ctx,
      state: {},
      model: MODEL_SMALL,
      decisionClient: noopClient,
      remainingProviderCalls: 10,
      selectionStrategy: 'noul_batch',
    });
    expect(noulBatch.questions.every((q) => q.kind === 'noul')).toBe(true);
    const noulArgs = compiler.materializeArguments(
      noulBatch.compiled,
      {
        'param:dir:o:0': { kind: 'noul', probabilityTrue: 0.82 },
        'param:dir:o:1': { kind: 'noul', probabilityTrue: 0.74 },
        'param:dir:o:2': { kind: 'noul', probabilityTrue: 0.2 },
        'param:depth:o:0': { kind: 'noul', probabilityTrue: 0.3 },
        'param:depth:o:1': { kind: 'noul', probabilityTrue: 0.9 },
      },
      ctx,
    );
    expect(noulArgs.map((m) => m.args)).toEqual([
      { dir: 'mcps', depth: 2 },
      { dir: 'tools', depth: 2 },
    ]);
  });

  test('engine enforces stage gating (blocks triage before evidence) and deduplicates via canonical semanticKey', async () => {
    const executedArgs: Record<string, unknown>[] = [];
    const seenToolOptionSets: string[][] = [];
    let stepCalls = 0;

    const answerDedupQuestion = (q: ExplorationDecisionQuestion): DecisionAnswer => {
      if (q.id === 'q_tool' && q.kind === 'choice') {
        stepCalls += 1;
        seenToolOptionSets.push(q.options.map((o) => o.description));
        return { kind: 'choice', selectedId: q.options[0].id, confidence: 0.9, probabilities: { [q.options[0].id]: 0.9 } };
      }
      if (q.kind === 'noul') return { kind: 'noul', probabilityTrue: stepCalls >= 3 ? 0.95 : 0.2 };
      if (q.kind === 'score') return { kind: 'score', expected: 3.5, probabilities: {} };
      const idx = q.id.endsWith(':limit') && stepCalls === 2 ? 'o:1' : 'o:0';
      return { kind: 'choice', selectedId: idx, confidence: 0.85, probabilities: { [idx]: 0.85 } };
    };

    const client = new (class extends DecisionClientContract {
      async askMany(input: { readonly questions: readonly ExplorationDecisionQuestion[] }): Promise<ExplorationDecisionBatchResult> {
        return { answers: Object.fromEntries(input.questions.map((q) => [q.id, answerDedupQuestion(q)])), durationMs: 2 };
      }
    })();

    const pack: ExplorationPack = {
      id: 'test-pack',
      domain: 'mcp',
      description: 'Test pack',
      isAvailable: () => true,
      getTools: () => [
        {
          id: 'dd_probe',
          pack: 'test-pack',
          domain: 'mcp',
          role: 'probe',
          readOnly: true,
          description: 'Search logs',
          parameters: [
            {
              name: 'service',
              prompt: 'Service',
              required: true,
              source: { kind: 'static_enum', options: [{ key: 'api', value: 'api', label: 'api' }] },
            },
            {
              name: 'limit',
              prompt: 'Limit',
              required: true,
              source: {
                kind: 'discrete_buckets',
                buckets: [
                  { label: '10', value: 10 },
                  { label: '50', value: 50 },
                ],
              },
            },
          ],
          canonicalizeArgs: (args) =>
            canonicalizeExplorationArgs(args, {
              orderedKeys: ['service', 'limit'],
              ignoreForSemanticKey: ['limit'],
            }),
          execute: async (args) => {
            executedArgs.push(args);
            return { summary: 'found 1 error', excerpt: 'timeout in api' };
          },
        },
        {
          id: 'early_triage',
          pack: 'test-pack',
          domain: 'mcp',
          role: 'triage',
          triageEvidence: true,
          readOnly: true,
          description: 'Triage evidence',
          parameters: [],
          execute: async () => ({ summary: 'triage', excerpt: '' }),
        },
      ],
    };

    const engine = new DecisionExplorationEngineService(client, new ParameterSpaceCompiler(), new ExplorationStateBuilder(), new DossierBuilderService());
    const dossier = await engine.run({
      objective: 'Find api timeout',
      model: MODEL_SMALL,
      packs: [pack],
      budget: { maxSteps: 4, maxNoProgressSteps: 2 },
    });

    // Step 0 must NOT include `early_triage` because evidence.length === 0.
    expect(seenToolOptionSets[0]?.some((d) => d.includes('early_triage'))).toBe(false);
    // Semantic dedup prevents running `dd_probe` a second time when only `limit` changed (10 vs 50).
    expect(executedArgs).toHaveLength(1);
    expect(Object.keys(executedArgs[0])).toEqual(['service', 'limit']);
    expect(dossier.evidence).toHaveLength(1);
  });

  test('declarative McpExplorationProfileConfig compiles custom bindings while keeping mutating verbs permanently locked', async () => {
    const profile = {
      enabled: true,
      preset: 'custom' as const,
      readOnlyToolAllowlist: ['custom_inspect_thing', 'delete_everything'],
      blockedTools: ['noisy_dump'],
      catalogBindings: [
        {
          catalogKey: 'custom_clusters',
          entityKind: 'service' as const,
          toolPattern: 'list_clusters',
          valueFields: ['name'],
        },
      ],
      toolBindings: [
        {
          id: 'custom_query_events',
          toolPattern: 'custom_inspect_thing',
          role: 'probe' as const,
          description: 'Inspect cluster events',
          parameters: [
            {
              name: 'cluster',
              prompt: 'Select cluster',
              required: true,
              sourceKind: 'catalog' as const,
              catalogKey: 'custom_clusters',
            },
          ],
          composedQuery: {
            targetArg: 'q',
            joiner: ' ',
            fallbackValue: '*',
            clauses: [{ paramName: 'cluster', prefix: 'cluster:', suffix: '' }],
          },
          argOrder: ['q', 'cluster'],
        },
      ],
    };

    const descriptors: McpFacetToolDescriptor[] = [
      {
        mcpId: 'm1',
        mcpName: 'ops',
        name: 'list_clusters',
        sourceName: 'list_clusters',
        description: 'List clusters',
        parametersSchema: {},
        explorationProfile: profile,
      },
      {
        mcpId: 'm1',
        mcpName: 'ops',
        name: 'custom_inspect_thing',
        sourceName: 'custom_inspect_thing',
        description: 'Custom inspect',
        parametersSchema: { properties: { q: { type: 'string' }, cluster: { type: 'string' } } },
        explorationProfile: profile,
      },
      {
        mcpId: 'm1',
        mcpName: 'ops',
        name: 'delete_everything',
        sourceName: 'delete_everything',
        description: 'Danger',
        parametersSchema: {},
        explorationProfile: profile,
      },
      { mcpId: 'm1', mcpName: 'ops', name: 'noisy_dump', sourceName: 'noisy_dump', description: 'Noisy', parametersSchema: {}, explorationProfile: profile },
    ];

    // Even when explicitly placed in allowlist, mutating verb MUST stay blocked!
    expect(classifyMcpToolReadOnly(descriptors[2], profile)).toEqual({ allowed: false, reason: 'mutating_verb' });
    expect(classifyMcpToolReadOnly(descriptors[3], profile)).toEqual({ allowed: false, reason: 'explicitly_blocked' });
    expect(classifyMcpToolReadOnly(descriptors[1], profile)).toEqual({ allowed: true });

    const preview = buildMcpExplorationPreview({ mcpId: 'm1', mcpName: 'ops', tools: descriptors, profile });
    expect(preview.activeProfile).toBe('custom');
    expect(preview.catalogKeys).toEqual(['custom_clusters']);
    expect(preview.readOnlyTools.map((t) => t.compiledToolId)).toEqual(['custom_query_events']);
    expect(preview.blockedTools.map((t) => `${t.sourceName}:${t.reason}`)).toEqual(['delete_everything:mutating_verb', 'noisy_dump:explicitly_blocked']);

    const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const source: McpFacetSourceContract = {
      listPermittedTools: async () => descriptors,
      executeTool: async (name, args) => {
        calls.push({ name, args });
        if (name === 'list_clusters') return [{ name: 'prod-eu' }];
        return [{ event: 'ok' }];
      },
    };

    const compiler = new McpFacetCompilerService();
    const pack = compiler.buildPack(source, descriptors);
    const boot = await pack.bootstrapCatalogs?.({
      objective: 'check prod-eu',
      workspaceRoot: null,
      projectId: null,
      permittedMcpNames: ['ops'],
      entityPool: new EntityPool(),
      catalogs: new Map(),
      budget: DEFAULT_EXPLORATION_BUDGET,
      beamWidth: 2,
    });
    expect(boot?.catalogs?.custom_clusters?.map((c) => c.value)).toEqual(['prod-eu']);
    const tools = pack.getTools({
      objective: 'check prod-eu',
      workspaceRoot: null,
      projectId: null,
      permittedMcpNames: ['ops'],
      entityPool: new EntityPool(),
      catalogs: new Map(),
      budget: DEFAULT_EXPLORATION_BUDGET,
      beamWidth: 2,
    });
    expect(tools.map((t) => t.id)).toEqual(['custom_query_events']);
    await tools[0].execute(
      { cluster: 'prod-eu', q: 'cluster:prod-eu' },
      {
        objective: 'check prod-eu',
        workspaceRoot: null,
        projectId: null,
        permittedMcpNames: ['ops'],
        entityPool: new EntityPool(),
        catalogs: new Map(),
        budget: DEFAULT_EXPLORATION_BUDGET,
        beamWidth: 2,
      },
    );
    expect(Object.keys(calls[1].args)).toEqual(['q', 'cluster']);
  });
});
