import { describe, expect, mock, test, beforeEach } from 'bun:test';
import { KnowledgeService } from '@/server/lilka/knowledge/domain/services/knowledge.service';
import type { RetrieveKnowledgeUseCase } from '@/server/lilka/knowledge/domain/use-cases/retrieve-knowledge.use-case';
import type { UUID } from '@/server/shared/types/uuid';

describe('KnowledgeService', () => {
  let retrieveKnowledgeUseCase: RetrieveKnowledgeUseCase;
  let service: KnowledgeService;

  beforeEach(() => {
    retrieveKnowledgeUseCase = {
      execute: mock().mockResolvedValue([{ content: 'knowledge 1' }]),
    } as unknown as RetrieveKnowledgeUseCase;

    service = new KnowledgeService(retrieveKnowledgeUseCase);
  });

  test('should call retrieveKnowledgeUseCase when retrieveKnowledge is called', async () => {
    const kbIds: UUID[] = ['uuid-1' as UUID];
    const result = await service.retrieveKnowledge(kbIds, 'query', 10);

    expect(retrieveKnowledgeUseCase.execute).toHaveBeenCalledWith(kbIds, 'query', 10);
    expect(result).toEqual([{ content: 'knowledge 1' }]);
  });
});
