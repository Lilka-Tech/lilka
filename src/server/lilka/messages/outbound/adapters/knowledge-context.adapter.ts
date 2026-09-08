import { Injectable } from '@nestjs/common';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { KnowledgeContextContract } from '../../domain/contracts/knowledge-context.contract';

@Injectable()
export class KnowledgeContextAdapter extends KnowledgeContextContract {
  constructor(private readonly retrieval: KnowledgeRetrievalService) {
    super();
  }

  async buildContext(input: Parameters<KnowledgeContextContract['buildContext']>[0]): Promise<string> {
    return (await this.prepareContext(input)).context;
  }

  override async prepareContext(input: Parameters<KnowledgeContextContract['buildContext']>[0]) {
    if (process.env.LILKA_KNOWLEDGE_V2 === 'false' || !input.projectId) return { context: '', citations: [] };
    const result = await this.retrieval.retrieveForAgent({
      agentId: input.agentId,
      projectId: input.projectId,
      query: input.query,
    });
    return this.retrieval.prepareContext(result);
  }
}
