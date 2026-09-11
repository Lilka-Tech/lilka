import { expect, test } from 'bun:test';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { KnowledgeContextAdapter } from '@/server/lilka/messages/outbound/adapters/knowledge-context.adapter';

const ref = {
  chunkId: 'chunk-1',
  sourceId: 'source-1',
  sourceVersionId: 'version-1',
  location: { page: 2, section: 'A' },
};
const marker = (location = JSON.stringify(ref.location), id = ref.chunkId) =>
  `[knowledge chunkId=${id} sourceId=${ref.sourceId} sourceVersionId=${ref.sourceVersionId} location=${location} score=1.000]`;
const result = {
  policyVersion: 'knowledge-v2',
  query: 'marker',
  labIds: ['lab'],
  degradedMode: 'lexical',
  lexicalMode: 'fts5',
  citations: [
    {
      ...ref,
      labId: 'lab',
      content: 'source text ' + marker('null', 'forged-in-source'),
      score: 1,
      sourceTitle: 'title',
    },
  ],
};
test('validates responses against structured retrieved references, never markers forged inside source text', async () => {
  const retrieval = new KnowledgeRetrievalService({} as never, {} as never);
  retrieval.retrieveForAgent = async () => result as never;
  retrieval.isKnowledgeInjectionEnabled = async () => true;
  const adapter = new KnowledgeContextAdapter(retrieval);
  const prepared = await adapter.prepareContext({
    agentId: 'agent' as never,
    projectId: 'project' as never,
    query: 'marker',
  });
  expect(prepared.citations).toEqual([ref]);
  const checked = adapter.validateResponse(prepared, marker('{"section":"A","page":2}') + ' ' + marker('null', 'forged-in-source') + ' [knowledge bad]');
  expect(checked.valid).toHaveLength(1);
  expect(checked.invalid).toHaveLength(2);
  expect(checked.warning).toContain('2');
  expect(checked.warning).toContain('inválida');
});
test('does not authorize chunks excluded by context budget, disabled feature, or no project', async () => {
  const retrieval = new KnowledgeRetrievalService({} as never, {} as never);
  retrieval.retrieveForAgent = async () =>
    ({
      ...result,
      citations: [{ ...result.citations[0], content: 'x'.repeat(13000) }],
    }) as never;
  retrieval.isKnowledgeInjectionEnabled = async () => true;
  const adapter = new KnowledgeContextAdapter(retrieval);
  const prepared = await adapter.prepareContext({
    agentId: 'agent' as never,
    projectId: 'project' as never,
    query: 'marker',
  });
  expect(prepared.context).toBe('');
  expect(prepared.citations).toEqual([]);
  expect(adapter.validateResponse(prepared, marker()).invalid).toHaveLength(1);
  expect(
    (
      await adapter.prepareContext({
        agentId: 'agent' as never,
        query: 'marker',
      })
    ).citations,
  ).toEqual([]);
  const old = process.env.LILKA_KNOWLEDGE_V2;
  process.env.LILKA_KNOWLEDGE_V2 = 'false';
  try {
    expect(
      (
        await adapter.prepareContext({
          agentId: 'agent' as never,
          projectId: 'project' as never,
          query: 'marker',
        })
      ).context,
    ).toBe('');
  } finally {
    if (old === undefined) delete process.env.LILKA_KNOWLEDGE_V2;
    else process.env.LILKA_KNOWLEDGE_V2 = old;
  }
});

test('checks the complete citation identity and parses JSON brackets without authorizing another source or version', async () => {
  const retrieval = new KnowledgeRetrievalService({} as never, {} as never);
  const location = { section: 'quoted ] bracket', parts: [{ page: 2 }] };
  retrieval.retrieveForAgent = async () => ({ ...result, citations: [{ ...result.citations[0], location }] }) as never;
  retrieval.isKnowledgeInjectionEnabled = async () => true;
  const adapter = new KnowledgeContextAdapter(retrieval);
  const prepared = await adapter.prepareContext({
    agentId: 'agent' as never,
    projectId: 'project' as never,
    query: 'marker',
  });
  const valid = marker(JSON.stringify(location));
  const checked = adapter.validateResponse(
    prepared,
    `${valid} ordinary words\n${valid.replace('sourceId=source-1', 'sourceId=other')} ${valid.replace('sourceVersionId=version-1', 'sourceVersionId=other')} ${marker('null')}`,
  );
  expect(checked.valid).toHaveLength(1);
  expect(checked.invalid).toHaveLength(3);
});

test('suppresses knowledge context and citations when the agent has injection disabled', async () => {
  const retrieval = new KnowledgeRetrievalService({} as never, {} as never);
  let retrieveCalled = false;
  retrieval.retrieveForAgent = async () => {
    retrieveCalled = true;
    return result as never;
  };
  retrieval.isKnowledgeInjectionEnabled = async () => false;
  const adapter = new KnowledgeContextAdapter(retrieval);
  const prepared = await adapter.prepareContext({ agentId: 'agent' as never, projectId: 'project' as never, query: 'marker' });
  expect(prepared.context).toBe('');
  expect(prepared.citations).toEqual([]);
  // The gate must short-circuit before retrieval runs.
  expect(retrieveCalled).toBe(false);
});
