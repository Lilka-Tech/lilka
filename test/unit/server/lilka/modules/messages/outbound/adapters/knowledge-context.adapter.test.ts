import { describe, expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { KnowledgeContextAdapter } from '@/server/lilka/messages/outbound/adapters/knowledge-context.adapter';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';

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
