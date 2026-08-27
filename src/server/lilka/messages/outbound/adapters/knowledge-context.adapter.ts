import { Injectable } from '@nestjs/common';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { KnowledgeContextContract } from '../../domain/contracts/knowledge-context.contract';

@Injectable()
export class KnowledgeContextAdapter implements KnowledgeContextContract {
  constructor(private readonly retrieval: KnowledgeRetrievalService) {}

  async buildContext(input: Parameters<KnowledgeContextContract['buildContext']>[0]): Promise<string> {
    if (process.env.LILKA_KNOWLEDGE_V2 === 'false') return '';
    if (!input.projectId) return '';
    const result = await this.retrieval.retrieveForAgent({ agentId: input.agentId, projectId: input.projectId, query: input.query });
    return this.retrieval.formatContext(result);
  }
}
