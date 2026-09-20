import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import type { DecisionRequest } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { MEMORY_INJECTION_TUNING, MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { renderMemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { BuildMemoryContextUseCase } from '@/server/lilka/memories/domain/use-cases/build-memory-context.use-case';
import { KnowledgeContextAdapter } from '@/server/lilka/messages/outbound/adapters/knowledge-context.adapter';
import { MemoryContextAdapter } from '@/server/lilka/messages/outbound/adapters/memory-context.adapter';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

const engine = {
  kind: 'decision',
  id: '00000000-0000-4000-8000-000000000001',
} as const;
function agent(settings: object = {}): AgentEntity {
  return {
    id: 'agent',
    cognitivePolicy: CognitivePolicySchema.parse({
      version: 1,
      controller: 'closed',
      routes: { loop: { engines: [engine] } },
      ...settings,
    }),
  } as AgentEntity;
}
function runtime(
  select: (request: DecisionRequest, question: DecisionRequest['space']['questions'][number]) => string = (_request, question) => question.options[0].id,
) {
  const requests: DecisionRequest[] = [];
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const telemetry = new DecisionTelemetryService({
    appendExecutionEvent: async (_id: string, event: (typeof events)[number]) => {
      events.push(event);
    },
  } as never);
  const registry = {
    resolveEngine: async (ref: unknown) => ({
      ref,
      name: 'Context selector',
      backend: 'fixture',
      capabilities: ['selection'],
      supportsSpeculativeFanOut: true,
      adapter: {
        supportsSpeculativeFanOut: () => true,
        decide: async (request: DecisionRequest) => {
          requests.push(request);
          return {
            domain: request.domain,
            backend: 'fixture',
            durationMs: 0,
            selections: request.space.questions.map((question) => ({
              questionId: question.id,
              candidateId: select(request, question),
              label: '',
            })),
          };
        },
      },
    }),
  };
  const coordinator = new CognitiveRuntimeTurnCoordinator(
    new DecisionOrchestratorService(new RuntimeStateBuilderService(), new DecisionCandidateBuilderService(), registry as never, telemetry, {
      warn() {},
    } as never),
    telemetry,
  );
  return { coordinator, telemetry, requests, events };
}
function memoryFixture(runtimeInput = runtime()) {
  const calls: Array<{ name: string; scope: { type: string; id: string } }> = [];
  const pages = [
    {
      id: 'answer',
      title: 'Release code',
      content: 'The approved release code is LILKA_742.',
    },
    { id: 'irrelevant', title: 'Lunch', content: 'Lunch is tomato soup.' },
  ];
  const service = new MemoryContextService(
    {
      hasStore: async () => true,
      callTool: async (input: (typeof calls)[number]) => {
        calls.push(input);
        return [
          {
            type: 'text',
            text: JSON.stringify(input.name === 'memory_query' ? { hits: pages } : { pages: [] }),
          },
        ];
      },
    } as never,
    { findOne: async () => ({ localFolderPath: '/tmp/fixture' }) } as never,
  );
  return {
    ...runtimeInput,
    calls,
    pages,
    adapter: new MemoryContextAdapter(new BuildMemoryContextUseCase(service), runtimeInput.coordinator, runtimeInput.telemetry),
  };
}
function knowledgeFixture(runtimeInput = runtime()) {
  const retrieved: unknown[] = [];
  const citations = [
    {
      chunkId: 'chunk-a',
      sourceTitle: 'Release code',
      content: 'The launch code is KNOWLEDGE_984.',
      score: 1,
      sourceId: 'source',
      sourceVersionId: 'version',
      location: {},
    },
    {
      chunkId: 'chunk-b',
      sourceTitle: 'Lunch',
      content: 'The menu has soup.',
      score: 0.1,
      sourceId: 'source',
      sourceVersionId: 'version',
      location: {},
    },
  ];
  const retrieval = {
    isKnowledgeInjectionEnabled: async () => true,
    retrieveForAgent: async (input: unknown) => {
      retrieved.push(input);
      return { citations, query: 'q', labIds: [], policyVersion: 'v1' };
    },
    prepareContext: (result: { citations: typeof citations }) => ({
      context: result.citations.map((citation) => `[knowledge chunkId=${citation.chunkId}] ${citation.content}`).join('\n'),
      citations: result.citations,
    }),
  };
  return {
    ...runtimeInput,
    retrieved,
    adapter: new KnowledgeContextAdapter(retrieval as never, runtimeInput.coordinator, runtimeInput.telemetry),
  };
}

describe('cognitive policy selects actual context (CRU-16/17/19/20)', () => {
  test('disabled memory retrieval performs no store calls and records the skip', async () => {
    const f = memoryFixture();
    const context = await f.adapter.buildContext({
      agent: agent({ memory: { retrieval: false } }),
      userProfileId: 'u',
      projectId: 'p' as never,
      query: 'release',
      traceId: 'trace',
    });
    expect(renderMemoryContextBundle(context)).toBe('');
    expect(f.calls).toHaveLength(0);
    expect(f.events.some((event) => event.payload.operation === 'memory_selection' && event.payload.reason === 'retrieval_disabled')).toBe(true);
  });
  test('retrieves only configured scopes and exposes only selected authorized entries in a later agent prompt', async () => {
    const f = memoryFixture(runtime((_request, question) => (question.options[0].label.includes('Release code') ? question.options[0].id : 'IGNORE')));
    const configured = agent({
      routes: {
        loop: { engines: [engine] },
        memory_selection: { engines: [engine] },
      },
      memory: { scopes: ['project'], maxResults: 1 },
    });
    const context = await f.adapter.buildContext({
      agent: configured,
      userProfileId: 'u',
      projectId: 'p' as never,
      query: 'release',
      traceId: 'trace',
    });
    const prompt = renderMemoryContextBundle(context);
    expect(f.calls.every((call) => call.scope.type === 'project')).toBe(true);
    expect(prompt).toContain('LILKA_742');
    expect(prompt).not.toContain('tomato soup');
    expect(context.userMemory).toBeUndefined();
    expect(f.requests.map((request) => request.domain)).toEqual(['memory_routing']);
  });
  test('explicit selection of no memories injects none even though retrieval found useful records', async () => {
    const f = memoryFixture(runtime(() => 'IGNORE'));
    const context = await f.adapter.buildContext({
      agent: agent({ routes: { memory_selection: { engines: [engine] } } }),
      projectId: 'p' as never,
      query: 'release',
    });
    expect(renderMemoryContextBundle(context)).toBe('');
  });
  test.each([
    ['user and project', ['user', 'project']],
    ['project only', ['project']],
  ] as const)('explicit selected entries preserve aggregate query and briefing budgets for %s (CRU-17)', async (_label, scopes) => {
    const selectedIds: string[] = [];
    const f = runtime((_request, question) => {
      if (question.options[0].label.includes('Exclude')) return 'IGNORE';
      selectedIds.push(question.options[0].id.slice('memory:'.length));
      return question.options[0].id;
    });
    const calls: Array<{ name: string; scope: { type: string; id: string } }> = [];
    const service = new MemoryContextService(
      {
        hasStore: async () => true,
        callTool: async (input: (typeof calls)[number]) => {
          calls.push(input);
          const source = input.name === 'memory_query' ? 'query' : 'briefing';
          const content = `Always retain ${input.scope.type} ${source} RELEASE_CONTEXT. ${'bounded content '.repeat(source === 'query' ? 115 : 170)}`;
          const pages = [
            { id: `${source}-excluded`, title: 'Release Exclude', content: 'Always exclude OMITTED_ENTRY from the final context.' },
            ...Array.from({ length: 8 }, (_, index) => ({ id: `${source}-${index}`, title: 'Release retained', content })),
            { id: `${source}-overflow`, title: 'Release overflow', content: 'Always exclude OUTSIDE_BUDGET from the final context.' },
          ];
          return [{ type: 'text', text: JSON.stringify(source === 'query' ? { hits: pages } : { pages }) }];
        },
      } as never,
      { findOne: async () => ({ localFolderPath: '/tmp/authorized-memory-budget' }) } as never,
    );
    const adapter = new MemoryContextAdapter(new BuildMemoryContextUseCase(service), f.coordinator, f.telemetry);
    const context = await adapter.buildContext({
      agent: agent({ memory: { scopes, maxResults: 100, selectionFallback: 'error' }, routes: { memory_selection: { engines: [engine] } } }),
      userProfileId: 'user-budget',
      projectId: 'project-budget' as never,
      query: 'release',
      traceId: 'trace',
    });
    expect([...new Set(calls.map((call) => call.scope.type))].sort()).toEqual([...scopes].sort());
    expect(calls).toHaveLength(scopes.length * 2);
    const keptScopes = [context.userMemory, context.projectMemory].filter((scope) => scope !== undefined);
    expect(keptScopes.map((scope) => scope.scopeType).sort()).toEqual([...scopes].sort());
    const allEntries = keptScopes.flatMap((scope) => scope.entries);
    expect(allEntries.map((entry) => entry.id).sort()).toEqual([...selectedIds].sort());
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0].space.questions.some((question) => question.options[0].label.includes('Exclude'))).toBe(true);
    for (const scope of keptScopes) {
      expect(scope.profile).toBeUndefined();
      const limits =
        scope.scopeType === 'user'
          ? { query: MEMORY_INJECTION_TUNING.budget.userRelevantChars, briefing: MEMORY_INJECTION_TUNING.budget.userBriefingChars }
          : { query: MEMORY_INJECTION_TUNING.budget.projectRelevantChars, briefing: MEMORY_INJECTION_TUNING.budget.projectBriefingChars };
      for (const source of ['query', 'briefing'] as const) {
        const entries = scope.entries.filter((entry) => entry.id.includes(`:${source}-`));
        const retained = entries.map((entry) => entry.content).join('\n');
        expect(entries.length).toBeGreaterThanOrEqual(2);
        expect(retained.length).toBeGreaterThan(limits[source] * 0.8);
        expect(retained.length).toBeLessThanOrEqual(limits[source]);
        expect(retained).toContain(`${scope.scopeType} ${source} RELEASE_CONTEXT`);
      }
    }
    const prompt = renderMemoryContextBundle(context);
    expect(prompt).not.toContain('OMITTED_ENTRY');
    expect(prompt).not.toContain('OUTSIDE_BUDGET');
    expect(allEntries.every((entry) => entry.id.startsWith('user:user-budget:') || entry.id.startsWith('project:project-budget:'))).toBe(true);
  });
  test.each(['skip', 'error'] as const)('missing memory selection engine applies %s instead of retaining everything', async (selectionFallback) => {
    const f = memoryFixture();
    const pending = f.adapter.buildContext({
      agent: agent({ memory: { selectionFallback } }),
      projectId: 'p' as never,
      query: 'release',
    });
    if (selectionFallback === 'error')
      await expect(pending).rejects.toMatchObject({
        code: 'COGNITIVE_OPERATION_UNSUPPORTED',
        operation: 'memory_selection',
      });
    else expect(renderMemoryContextBundle(await pending)).toBe('');
    expect(f.requests).toHaveLength(0);
  });
  test('maxResults zero and empty scopes prevent memory retrieval', async () => {
    for (const memory of [{ maxResults: 0 }, { scopes: [] }]) {
      const f = memoryFixture();
      expect(
        renderMemoryContextBundle(
          await f.adapter.buildContext({
            agent: agent({ memory }),
            userProfileId: 'u',
            projectId: 'p' as never,
            query: 'release',
          }),
        ),
      ).toBe('');
      expect(f.calls).toHaveLength(0);
    }
  });
  test('disabled Knowledge retrieval performs no search and records why', async () => {
    const f = knowledgeFixture();
    expect(
      await f.adapter.prepareContext({
        agent: agent({ knowledge: { retrieval: false } }),
        agentId: 'a' as never,
        projectId: 'p' as never,
        query: 'release',
        traceId: 'trace',
      }),
    ).toEqual({ context: '', citations: [] });
    expect(f.retrieved).toHaveLength(0);
    expect(f.events.some((event) => event.payload.reason === 'retrieval_disabled')).toBe(true);
  });
  test('Knowledge engine selection enters the actual prompt with provenance and excludes unrelated chunks', async () => {
    const f = knowledgeFixture(runtime((_request, question) => (question.id.includes('chunk-a') ? 'chunk:chunk-a' : 'IGNORE')));
    const result = await f.adapter.prepareContext({
      agent: agent({
        routes: {
          loop: { engines: [engine] },
          knowledge_selection: { engines: [engine] },
        },
      }),
      agentId: 'a' as never,
      projectId: 'p' as never,
      query: 'launch code',
    });
    expect(result.context).toContain('KNOWLEDGE_984');
    expect(result.context).toContain('chunkId=chunk-a');
    expect(result.context).not.toContain('soup');
    expect(result.citations.map((citation) => citation.chunkId)).toEqual(['chunk-a']);
    expect(f.requests.map((request) => request.domain)).toEqual(['knowledge_gate']);
  });
  test.each(['retrieval_order', 'skip', 'error'] as const)('Knowledge missing selector honors %s explicitly', async (selectionFallback) => {
    const f = knowledgeFixture();
    const pending = f.adapter.prepareContext({
      agent: agent({ knowledge: { selectionFallback } }),
      agentId: 'a' as never,
      projectId: 'p' as never,
      query: 'release',
      traceId: 'trace',
    });
    if (selectionFallback === 'error')
      await expect(pending).rejects.toMatchObject({
        code: 'COGNITIVE_OPERATION_UNSUPPORTED',
        operation: 'knowledge_selection',
      });
    else expect((await pending).citations.length).toBe(selectionFallback === 'skip' ? 0 : 2);
    expect(f.events.some((event) => event.payload.reason === 'selection_route_missing')).toBe(true);
  });
  test('caller cancellation during selection never degrades to retrieval order', async () => {
    const failure = new DOMException('User cancelled', 'AbortError');
    const controller = new AbortController();
    const f = knowledgeFixture(
      runtime(() => {
        controller.abort(failure);
        throw failure;
      }),
    );
    await expect(
      f.adapter.prepareContext({
        agent: agent({
          routes: { knowledge_selection: { engines: [engine] } },
        }),
        agentId: 'a' as never,
        projectId: 'p' as never,
        query: 'release',
        abortSignal: controller.signal,
      }),
    ).rejects.toBe(failure);
  });
});
