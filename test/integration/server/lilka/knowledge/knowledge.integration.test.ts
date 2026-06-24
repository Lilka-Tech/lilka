import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test';
import { KnowledgeModule } from '@/server/lilka/knowledge/knowledge.module';
import { KnowledgeContract } from '@/server/lilka/knowledge/domain/contracts/knowledge.contract';
import { EmbeddingService } from '@/server/lilka/knowledge/domain/contracts/embedding-service.contract';
import { KnowledgeBaseRepository } from '@/server/lilka/knowledge/domain/repositories/knowledge-base.repository';
import { KnowledgeDocumentRepository } from '@/server/lilka/knowledge/domain/repositories/knowledge-document.repository';
import { KnowledgeChunkRepository } from '@/server/lilka/knowledge/domain/repositories/knowledge-chunk.repository';
import { createTestApp } from '../setup';
import type { UUID } from '@/server/shared/types/uuid';

let app: any;
let knowledgeService: KnowledgeContract;
let kbRepo: KnowledgeBaseRepository;
let docRepo: KnowledgeDocumentRepository;
let chunkRepo: KnowledgeChunkRepository;
let embeddingService: EmbeddingService;

beforeAll(async () => {
  ({ app } = await createTestApp([KnowledgeModule]));
  
  knowledgeService = app.get(KnowledgeContract);
  kbRepo = app.get(KnowledgeBaseRepository);
  docRepo = app.get(KnowledgeDocumentRepository);
  chunkRepo = app.get(KnowledgeChunkRepository);
  embeddingService = app.get(EmbeddingService);

  embeddingService.embedContent = mock().mockResolvedValue([0.1, 0.2, 0.3]);
});

afterAll(async () => {
  await app.close();
});

describe('Knowledge Integration', () => {
  it('should ingest and retrieve knowledge', async () => {
    // 1. Create a Knowledge Base
    const kb = await kbRepo.save({
      name: 'Test KB',
      description: 'A test knowledge base',
    });
    
    // 2. Create a Document
    const doc = await docRepo.save({
      knowledgeBaseId: kb.id,
      title: 'Test Document',
      sourceUrl: 'http://test.com',
      content: 'This is the test document content',
    });
    
    // 3. Create Chunks
    await chunkRepo.saveChunks([
      {
        documentId: doc.id,
        content: 'This is the test chunk 1',
        embedding: [0.1, 0.2, 0.3], // Exact match
        index: 0,
      },
      {
        documentId: doc.id,
        content: 'This is the test chunk 2',
        embedding: [-0.1, -0.2, -0.3], // Opposite match
        index: 1,
      }
    ]);
    
    // 4. Retrieve knowledge
    const results = await knowledgeService.retrieveKnowledge([kb.id], 'test query', 1);
    
    expect(results.length).toBe(1);
    expect(results[0].content).toBe('This is the test chunk 1');
    expect(embeddingService.embedContent).toHaveBeenCalledWith('test query');
  });
});
