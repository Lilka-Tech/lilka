import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { DecisionCandidateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/decision-candidate-builder.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeStateBuilderService } from '@/server/lilka/cognitive-runtime/domain/services/runtime-state-builder.service';
import type { DecisionRequest, DecisionResult } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import { KnowledgeContextAdapter } from '@/server/lilka/messages/outbound/adapters/knowledge-context.adapter';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';

const AGENT_ID = 'agent-1' as never;
const PROJECT_ID = 'project-1' as never;

function baseCitation(overrides: Partial<{ chunkId: string; sourceId: string; sourceVersionId: string; score: number; content: string }> = {}) {
  return {
    labId: 'lab-1' as never,
    sourceId: (overrides.sourceId ?? 'source-1') as never,
    sourceVersionId: (overrides.sourceVersionId ?? 'version-1') as never,
    chunkId: (overrides.chunkId ?? 'chunk-1') as never,
    sourceTitle: 'Doc A',
    location: { page: 1 },
    lexicalScore: 1,
    semanticScore: null,
    score: overrides.score ?? 0.9,
    content: overrides.content ?? 'The answer is 42.',
  };
}

function fakeRetrieval(overrides: { isEnabled?: boolean; citations?: ReturnType<typeof baseCitation>[] } = {}) {
  const citations = overrides.citations ?? [baseCitation()];
  const calls = { retrieveForAgent: [] as unknown[], prepareContext: [] as unknown[] };
  return {
    isKnowledgeInjectionEnabled: async () => overrides.isEnabled ?? true,
    retrieveForAgent: async (input: unknown) => {
      calls.retrieveForAgent.push(input);
      return { policyVersion: 'knowledge-v2', query: 'q', labIds: [], degradedMode: 'hybrid', lexicalMode: 'fts5', citations };
    },
    prepareContext: (result: { citations: ReturnType<typeof baseCitation>[] }) => {
      calls.prepareContext.push(result);
      if (result.citations.length === 0) return { context: '', citations: [] };
      return {
        context: result.citations
          .map((c) => `[knowledge chunkId=${c.chunkId} sourceId=${c.sourceId} sourceVersionId=${c.sourceVersionId} location={} score=${c.score}]\n${c.content}`)
          .join('\n\n'),
        citations: result.citations.map((c) => ({ chunkId: c.chunkId, sourceId: c.sourceId, sourceVersionId: c.sourceVersionId, location: c.location })),
      };
    },
    calls,
  };
}

function baseAgent(overrides: Partial<AgentEntity> = {}): AgentEntity {
  return { id: AGENT_ID, name: 'Agent', decisionMode: DecisionMode.NONE, ...overrides } as AgentEntity;
}

describe('KnowledgeContextAdapter', () => {
  test('prepareContext returns empty context when called without input (on-demand retrieval only)', async () => {
    const adapter = new KnowledgeContextAdapter();
    expect(await adapter.prepareContext()).toEqual({ context: '', citations: [] });
  });

  test('prepareContext returns empty context when no retrieval service is injected', async () => {
    const adapter = new KnowledgeContextAdapter(undefined, undefined);
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?' });
    expect(result).toEqual({ context: '', citations: [] });
  });

  test('prepareContext returns empty context when projectId is missing', async () => {
    const retrieval = fakeRetrieval();
    const adapter = new KnowledgeContextAdapter(retrieval as never);
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: null, query: 'what?' });
    expect(result).toEqual({ context: '', citations: [] });
    expect(retrieval.calls.retrieveForAgent).toHaveLength(0);
  });

  test('prepareContext returns empty context when the agent has knowledge injection disabled', async () => {
    const retrieval = fakeRetrieval({ isEnabled: false });
    const adapter = new KnowledgeContextAdapter(retrieval as never);
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?' });
    expect(result).toEqual({ context: '', citations: [] });
    expect(retrieval.calls.retrieveForAgent).toHaveLength(0);
  });

  test('prepareContext returns empty context when retrieval finds no citations', async () => {
    const retrieval = fakeRetrieval({ citations: [] });
    const adapter = new KnowledgeContextAdapter(retrieval as never);
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?' });
    expect(result).toEqual({ context: '', citations: [] });
  });

  test('prepareContext renders marker-annotated context and citations via KnowledgeRetrievalService.prepareContext', async () => {
    const retrieval = fakeRetrieval();
    const adapter = new KnowledgeContextAdapter(retrieval as never);
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what is the answer?' });

    expect(result.context).toContain('[knowledge chunkId=chunk-1 sourceId=source-1 sourceVersionId=version-1');
    expect(result.context).toContain('The answer is 42.');
    expect(result.citations).toEqual([{ chunkId: 'chunk-1', sourceId: 'source-1', sourceVersionId: 'version-1', location: { page: 1 } }]);
  });

  test('buildContext delegates to prepareContext and returns only the context string', async () => {
    const retrieval = fakeRetrieval();
    const adapter = new KnowledgeContextAdapter(retrieval as never);
    const context = await adapter.buildContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?' });
    expect(context).toContain('The answer is 42.');
  });

  test('prepareContext keeps every citation when no agent is supplied, even with a coordinator injected', async () => {
    const retrieval = fakeRetrieval({ citations: [baseCitation({ chunkId: 'chunk-1' }), baseCitation({ chunkId: 'chunk-2' })] });
    let coordinatorCalled = false;
    const coordinator = { shouldParticipate: () => (coordinatorCalled = true) } as never;
    const adapter = new KnowledgeContextAdapter(retrieval as never, coordinator);
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?' });

    expect(coordinatorCalled).toBe(false);
    expect(result.citations).toHaveLength(2);
  });

  test('prepareContext keeps every citation when the coordinator does not participate for the agent', async () => {
    const retrieval = fakeRetrieval({ citations: [baseCitation({ chunkId: 'chunk-1' }), baseCitation({ chunkId: 'chunk-2' })] });
    const coordinator = { shouldParticipate: () => false, prepareTurn: async () => ({ shadowRecords: [] }) } as never;
    const adapter = new KnowledgeContextAdapter(retrieval as never, coordinator);
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?', agent: baseAgent() });

    expect(result.citations).toHaveLength(2);
  });

  test('prepareContext filters citations down to the knowledge_gate decision when the coordinator materializes one', async () => {
    const retrieval = fakeRetrieval({ citations: [baseCitation({ chunkId: 'chunk-1' }), baseCitation({ chunkId: 'chunk-2' })] });
    let seenCandidates: unknown;
    const coordinator = {
      shouldParticipate: () => true,
      prepareTurn: async (input: { knowledgeCandidates: unknown }) => {
        seenCandidates = input.knowledgeCandidates;
        return { gatedKnowledgeChunkIds: ['chunk-1'], shadowRecords: [] };
      },
    } as never;
    const adapter = new KnowledgeContextAdapter(retrieval as never, coordinator);
    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?', agent });

    expect(seenCandidates).toEqual([
      { chunkId: 'chunk-1', score: 0.9, sourceTitle: 'Doc A' },
      { chunkId: 'chunk-2', score: 0.9, sourceTitle: 'Doc A' },
    ]);
    expect(result.citations).toEqual([{ chunkId: 'chunk-1', sourceId: 'source-1', sourceVersionId: 'version-1', location: { page: 1 } }]);
  });

  test('prepareContext keeps every citation when the knowledge_gate decision does not materialize (falls back to System 2)', async () => {
    const retrieval = fakeRetrieval({ citations: [baseCitation({ chunkId: 'chunk-1' }), baseCitation({ chunkId: 'chunk-2' })] });
    const coordinator = {
      shouldParticipate: () => true,
      prepareTurn: async () => ({ shadowRecords: [] }),
    } as never;
    const adapter = new KnowledgeContextAdapter(retrieval as never, coordinator);
    const agent = baseAgent({ decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
    const result = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?', agent });

    expect(result.citations).toHaveLength(2);
  });

  test('validateResponse validates markers produced by the rendered context against the stored citations', async () => {
    const retrieval = fakeRetrieval();
    const adapter = new KnowledgeContextAdapter(retrieval as never);
    const prepared = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?' });

    const marker = '[knowledge chunkId=chunk-1 sourceId=source-1 sourceVersionId=version-1 location={"page":1} score=1.000]';
    const checked = adapter.validateResponse(prepared, `The answer is 42. ${marker}`);
    expect(checked.valid).toHaveLength(1);
    expect(checked.invalid).toHaveLength(0);
  });
});

function closedKnowledgeFixture(
  options: {
    selection?: 'subset' | 'none' | 'unsupported' | 'missing';
    confidence?: number;
    decide?: (request: DecisionRequest) => Promise<DecisionResult>;
  } = {},
) {
  const requests: DecisionRequest[] = [];
  const telemetry = new DecisionTelemetryService({ appendExecutionEvent: async () => {} } as never);
  const registry = {
    resolve: async () => ({
      entity: { id: 'dm-1', backendKind: DecisionBackendKind.FAKE, supportsSpeculativeFanOut: true },
      adapter: {
        supportsSpeculativeFanOut: () => true,
        decide: async (request: DecisionRequest): Promise<DecisionResult> => {
          requests.push(request);
          if (options.decide) return options.decide(request);
          return {
            domain: request.domain,
            backend: DecisionBackendKind.FAKE,
            durationMs: 1,
            confidence: options.confidence ?? 0.95,
            selections:
              options.selection === 'missing'
                ? []
                : request.space.questions.map((question) => {
                    const id =
                      options.selection === 'unsupported'
                        ? 'UNSUPPORTED'
                        : options.selection === 'none' || question.id === 'knowledge_chunk:chunk-1'
                          ? 'IGNORE'
                          : 'chunk:chunk-2';
                    const candidate = question.options.find((option) => option.id === id) ?? question.options[0]!;
                    return { questionId: question.id, candidateId: candidate.id, label: candidate.label };
                  }),
          };
        },
      },
    }),
  };
  const coordinator = new CognitiveRuntimeTurnCoordinator(
    new DecisionOrchestratorService(new RuntimeStateBuilderService(), new DecisionCandidateBuilderService(), registry as never, telemetry, {
      warn: () => {},
    } as never),
    telemetry,
  );
  const retrieval = fakeRetrieval({
    citations: [baseCitation({ chunkId: 'chunk-1', content: 'Excluded content' }), baseCitation({ chunkId: 'chunk-2', content: 'Selected content' })],
  });
  const adapter = new KnowledgeContextAdapter(retrieval as never, coordinator);
  const agent = baseAgent({ executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY, decisionMode: DecisionMode.AUTHORITY, decisionModelId: 'dm-1' as never });
  const input = { agentId: AGENT_ID, projectId: PROJECT_ID, query: 'Find the selected policy', agent };
  return { adapter, retrieval, requests, input };
}

describe('System 1 Only knowledge context (CRP-32/36)', () => {
  test('materializes only the selected subset with the default domains and literal user goal', async () => {
    const fixture = closedKnowledgeFixture();
    const result = await fixture.adapter.prepareContext(fixture.input);
    expect(result.citations.map((citation) => citation.chunkId)).toEqual(['chunk-2']);
    expect(result.context).toContain('Selected content');
    expect(result.context).not.toContain('Excluded content');
    expect(fixture.requests.map((request) => request.domain)).toEqual(['knowledge_gate']);
    expect(fixture.requests[0]?.state.goal).toBe('Find the selected policy');
  });

  test('materializes an explicit empty selection as empty context', async () => {
    const fixture = closedKnowledgeFixture({ selection: 'none' });
    expect(await fixture.adapter.prepareContext(fixture.input)).toEqual({ context: '', citations: [] });
  });

  test.each([
    ['low confidence', { confidence: 0.1 }, 'confidence'],
    ['unsupported selection', { selection: 'unsupported' as const }, 'unsupported_action'],
    ['missing selection', { selection: 'missing' as const }, 'invalid_decision'],
  ])('rejects %s without injecting any retrieved content', async (_name, options, reason) => {
    const fixture = closedKnowledgeFixture(options);
    await expect(fixture.adapter.prepareContext(fixture.input)).rejects.toMatchObject({ code: 'SYSTEM_1_ONLY_UNSUPPORTED', reason });
    expect(fixture.retrieval.calls.prepareContext).toHaveLength(0);
  });

  test.each([
    { decisionModelId: null },
    { decisionMode: DecisionMode.NONE },
    { decisionMode: DecisionMode.SHADOW },
  ])('fails closed when knowledge authority is unavailable: %j', async (configuration) => {
    const fixture = closedKnowledgeFixture();
    Object.assign(fixture.input.agent, configuration);
    await expect(fixture.adapter.prepareContext(fixture.input)).rejects.toMatchObject({ code: 'SYSTEM_1_ONLY_UNSUPPORTED', reason: 'system_1_unavailable' });
    expect(fixture.retrieval.calls.prepareContext).toHaveLength(0);
  });

  test('fails closed when a configured gate has no coordinator', async () => {
    const fixture = closedKnowledgeFixture();
    const adapter = new KnowledgeContextAdapter(fixture.retrieval as never);
    await expect(adapter.prepareContext(fixture.input)).rejects.toMatchObject({ code: 'SYSTEM_1_ONLY_UNSUPPORTED', reason: 'system_1_unavailable' });
    expect(fixture.retrieval.calls.prepareContext).toHaveLength(0);
  });

  test('honors inherited closed execution even when the supplied agent configuration changed', async () => {
    const fixture = closedKnowledgeFixture({ confidence: 0.1 });
    fixture.input.agent.executionStrategy = ExecutionStrategy.SYSTEM_2_FIRST;
    await expect(withoutSystem2(() => fixture.adapter.prepareContext(fixture.input))).rejects.toMatchObject({
      code: 'SYSTEM_1_ONLY_UNSUPPORTED',
      reason: 'confidence',
    });
    expect(fixture.retrieval.calls.prepareContext).toHaveLength(0);
  });

  test('an explicitly disabled gate preserves authorized deterministic retrieval', async () => {
    const fixture = closedKnowledgeFixture();
    fixture.input.agent.decisionPolicy = { enabledDomains: ['tool_routing'] };
    fixture.input.agent.decisionModelId = null;
    const result = await fixture.adapter.prepareContext(fixture.input);
    expect(result.citations.map((citation) => citation.chunkId)).toEqual(['chunk-1', 'chunk-2']);
    expect(result.context).toContain('Excluded content');
    expect(result.context).toContain('Selected content');
    expect(fixture.requests).toHaveLength(0);
  });

  test.each([
    ExecutionStrategy.SYSTEM_2_ONLY,
    ExecutionStrategy.SYSTEM_2_FIRST,
    ExecutionStrategy.SYSTEM_1_FIRST,
  ])('%s keeps best-effort retrieval when gating cannot materialize', async (executionStrategy) => {
    const fixture = closedKnowledgeFixture({ confidence: 0.1 });
    fixture.input.agent.executionStrategy = executionStrategy;
    const result = await fixture.adapter.prepareContext(fixture.input);
    expect(result.citations.map((citation) => citation.chunkId)).toEqual(['chunk-1', 'chunk-2']);
    expect(result.context).toContain('Excluded content');
    expect(result.context).toContain('Selected content');
  });
});

describe('Knowledge cancellation preserves the caller reason (CRP-37)', () => {
  test('interrupts pending System 1 inference with the original AbortError instead of unsupported', async () => {
    const started = Promise.withResolvers<void>();
    const fixture = closedKnowledgeFixture({
      decide: async () => {
        started.resolve();
        return new Promise<DecisionResult>(() => {});
      },
    });
    fixture.input.agent.decisionPolicy = { inlineTimeoutMs: 40 };
    const controller = new AbortController();
    const failure = new DOMException('Knowledge request cancelled by user', 'AbortError');
    const pending = fixture.adapter.prepareContext({ ...fixture.input, abortSignal: controller.signal });
    await started.promise;
    controller.abort(failure);
    await expect(pending).rejects.toBe(failure);
    expect(fixture.retrieval.calls.prepareContext).toHaveLength(0);
    expect(fixture.requests[0]?.abortSignal?.aborted).toBe(true);
    expect(fixture.requests[0]?.abortSignal?.reason).toBe(failure);
  });

  test('rejects a pre-aborted request before retrieval or decisions', async () => {
    const fixture = closedKnowledgeFixture();
    const failure = new DOMException('Already cancelled', 'AbortError');
    await expect(fixture.adapter.prepareContext({ ...fixture.input, abortSignal: AbortSignal.abort(failure) })).rejects.toBe(failure);
    expect(fixture.retrieval.calls.retrieveForAgent).toHaveLength(0);
    expect(fixture.requests).toHaveLength(0);
  });

  test('rejects cancellation during retrieval even when knowledge gating is disabled', async () => {
    const fixture = closedKnowledgeFixture();
    fixture.input.agent.decisionPolicy = { enabledDomains: ['tool_routing'] };
    const controller = new AbortController();
    const failure = new DOMException('Cancelled during retrieval', 'AbortError');
    const retrieve = fixture.retrieval.retrieveForAgent;
    fixture.retrieval.retrieveForAgent = async (input) => {
      controller.abort(failure);
      return retrieve(input);
    };
    await expect(fixture.adapter.prepareContext({ ...fixture.input, abortSignal: controller.signal })).rejects.toBe(failure);
    expect(fixture.retrieval.calls.prepareContext).toHaveLength(0);
    expect(fixture.requests).toHaveLength(0);
  });
});
