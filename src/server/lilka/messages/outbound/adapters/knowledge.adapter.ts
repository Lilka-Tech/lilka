import { Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeContract as CoreKnowledgeContract } from '@/server/lilka/knowledge/domain/contracts/knowledge.contract';
import { KnowledgeContract } from '../../domain/contracts/knowledge.contract';

@Injectable()
export class KnowledgeAdapter extends KnowledgeContract {
  constructor(private readonly knowledgeContract: CoreKnowledgeContract) {
    super();
  }

  retrieveKnowledge(knowledgeBaseIds: UUID[], query: string, limit?: number): Promise<{ content: string }[]> {
    return this.knowledgeContract.retrieveKnowledge(knowledgeBaseIds, query, limit);
  }
}
