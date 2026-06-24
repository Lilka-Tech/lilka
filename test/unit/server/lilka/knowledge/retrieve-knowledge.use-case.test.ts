import { describe, expect, mock, test, beforeEach } from 'bun:test';
import { RetrieveKnowledgeUseCase } from '@/server/lilka/knowledge/domain/use-cases/retrieve-knowledge.use-case';
import type { EmbeddingService } from '@/server/lilka/knowledge/domain/contracts/embedding-service.contract';
import type { KnowledgeChunkRepository } from '@/server/lilka/knowledge/domain/repositories/knowledge-chunk.repository';
import type { UUID } from '@/server/shared/types/uuid';

describe('RetrieveKnowledgeUseCase', () => {
  let embeddingService: EmbeddingService;
  let chunkRepository: KnowledgeChunkRepository;
  let useCase: RetrieveKnowledgeUseCase;

  beforeEach(() => {
    embeddingService = {
      embedContent: mock().mockResolvedValue([0.1, 0.2, 0.3]),
    } as unknown as EmbeddingService;

    chunkRepository = {
      searchSimilar: mock().mockResolvedValue([{ content: 'test content' }]),
    } as unknown as KnowledgeChunkRepository;

    useCase = new RetrieveKnowledgeUseCase(embeddingService, chunkRepository);
  });

  test('should return empty array if knowledgeBaseIds is empty', async () => {
    const result = await useCase.execute([], 'test query');
    expect(result).toEqual([]);
    expect(embeddingService.embedContent).not.toHaveBeenCalled();
    expect(chunkRepository.searchSimilar).not.toHaveBeenCalled();
  });

  test('should retrieve knowledge using embedding and search', async () => {
    const kbIds: UUID[] = ['uuid-1' as UUID, 'uuid-2' as UUID];
    const result = await useCase.execute(kbIds, 'test query', 5);

    expect(embeddingService.embedContent).toHaveBeenCalledWith('test query');
    expect(chunkRepository.searchSimilar).toHaveBeenCalledWith(kbIds, [0.1, 0.2, 0.3], 5);
    expect(result).toEqual([{ content: 'test content' }]);
  });
});
