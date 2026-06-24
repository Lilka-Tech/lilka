import { Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeContract } from '../contracts/knowledge.contract';
import { RetrieveKnowledgeUseCase } from '../use-cases/retrieve-knowledge.use-case';

@Injectable()
export class KnowledgeService extends KnowledgeContract {
  constructor(private readonly retrieveKnowledgeUseCase: RetrieveKnowledgeUseCase) {
    super();
  }

  retrieveKnowledge(knowledgeBaseIds: UUID[], query: string, limit?: number): Promise<{ content: string }[]> {
    return this.retrieveKnowledgeUseCase.execute(knowledgeBaseIds, query, limit);
  }
}
