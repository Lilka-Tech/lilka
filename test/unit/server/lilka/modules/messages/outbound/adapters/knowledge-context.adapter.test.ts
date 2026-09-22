import { describe, expect, test } from 'bun:test';
import { KnowledgeContextAdapter } from '@/server/lilka/messages/outbound/adapters/knowledge-context.adapter';

const AGENT_ID = 'agent-1' as never;
const PROJECT_ID = 'project-1' as never;

function citation(chunkId = 'chunk-1', content = 'The answer is 42.') {
  return {
    labId: 'lab-1' as never,
    sourceId: 'source-1' as never,
    sourceVersionId: 'version-1' as never,
    chunkId: chunkId as never,
    sourceTitle: 'Doc A',
    location: { page: 1 },
    lexicalScore: 1,
    semanticScore: null,
    score: 0.9,
    content,
  };
}

function retrieval(options: { enabled?: boolean; citations?: ReturnType<typeof citation>[]; onRetrieve?: () => void } = {}) {
  const citations = options.citations ?? [citation()];
  const calls = { retrieve: [] as unknown[], prepare: [] as unknown[] };
  return {
    isKnowledgeInjectionEnabled: async () => options.enabled ?? true,
    retrieveForAgent: async (input: unknown) => {
      calls.retrieve.push(input);
      options.onRetrieve?.();
      return { policyVersion: 'knowledge-v2', query: 'q', labIds: [], degradedMode: 'hybrid', lexicalMode: 'fts5', citations };
    },
    prepareContext: (result: { citations: ReturnType<typeof citation>[] }) => {
      calls.prepare.push(result);
      return {
        context: result.citations.map((item) => `[knowledge chunkId=${item.chunkId}]\n${item.content}`).join('\n\n'),
        citations: result.citations.map(({ chunkId, sourceId, sourceVersionId, location }) => ({ chunkId, sourceId, sourceVersionId, location })),
      };
    },
    calls,
  };
}

describe('KnowledgeContextAdapter', () => {
  test('returns an empty context when input, retrieval, project, authorization, or citations are absent', async () => {
    expect(await new KnowledgeContextAdapter().prepareContext()).toEqual({ context: '', citations: [] });
    expect(await new KnowledgeContextAdapter().prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'q' })).toEqual({
      context: '',
      citations: [],
    });
    expect(await new KnowledgeContextAdapter(retrieval() as never).prepareContext({ agentId: AGENT_ID, projectId: null, query: 'q' })).toEqual({
      context: '',
      citations: [],
    });
    expect(
      await new KnowledgeContextAdapter(retrieval({ enabled: false }) as never).prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'q' }),
    ).toEqual({
      context: '',
      citations: [],
    });
    expect(
      await new KnowledgeContextAdapter(retrieval({ citations: [] }) as never).prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'q' }),
    ).toEqual({
      context: '',
      citations: [],
    });
  });

  test('preserves every authorized citation without a topology-specific selection branch', async () => {
    const service = retrieval({ citations: [citation('chunk-1', 'First'), citation('chunk-2', 'Second')] });
    const result = await new KnowledgeContextAdapter(service as never).prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'what?' });
    expect(result.context).toContain('First');
    expect(result.context).toContain('Second');
    expect(result.citations.map((item) => item.chunkId)).toEqual(['chunk-1', 'chunk-2']);
    expect(service.calls.prepare).toHaveLength(1);
  });

  test('buildContext returns the rendered context and validateResponse checks its citation markers', async () => {
    const adapter = new KnowledgeContextAdapter(retrieval() as never);
    expect(await adapter.buildContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'q' })).toContain('The answer is 42.');
    const prepared = await adapter.prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'q' });
    const marker = '[knowledge chunkId=chunk-1 sourceId=source-1 sourceVersionId=version-1 location={"page":1} score=1.000]';
    expect(adapter.validateResponse(prepared, `Answer ${marker}`).invalid).toHaveLength(0);
  });

  test('preserves pre-abort and cancellation-during-retrieval reasons', async () => {
    const before = new DOMException('Already cancelled', 'AbortError');
    const service = retrieval();
    await expect(
      new KnowledgeContextAdapter(service as never).prepareContext({
        agentId: AGENT_ID,
        projectId: PROJECT_ID,
        query: 'q',
        abortSignal: AbortSignal.abort(before),
      }),
    ).rejects.toBe(before);
    expect(service.calls.retrieve).toHaveLength(0);

    const controller = new AbortController();
    const during = new DOMException('Cancelled during retrieval', 'AbortError');
    const pending = retrieval({ onRetrieve: () => controller.abort(during) });
    await expect(
      new KnowledgeContextAdapter(pending as never).prepareContext({ agentId: AGENT_ID, projectId: PROJECT_ID, query: 'q', abortSignal: controller.signal }),
    ).rejects.toBe(during);
    expect(pending.calls.prepare).toHaveLength(0);
  });
});
