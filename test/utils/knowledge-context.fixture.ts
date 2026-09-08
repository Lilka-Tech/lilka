import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';

export function formattedKnowledgeFixture(): string {
  return new KnowledgeRetrievalService({} as never, {} as never).formatContext({
    policyVersion: 'knowledge-v2',
    query: 'deployment',
    labIds: ['lab-1'] as never,
    degradedMode: 'lexical',
    lexicalMode: 'fts5',
    citations: [
      {
        chunkId: 'chunk-1',
        labId: 'lab-1',
        sourceId: 'source-1',
        sourceVersionId: 'version-1',
        sourceTitle: 'PRIVATE SOURCE TITLE',
        content: 'The deployment uses blue-green releases.',
        score: 1,
        location: { page: 2 },
      },
    ] as never,
  });
}
