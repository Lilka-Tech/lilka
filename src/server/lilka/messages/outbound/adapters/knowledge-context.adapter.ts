import { Injectable, Optional } from '@nestjs/common';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { type ContextInput, KnowledgeContextContract, type PreparedKnowledgeContext } from '../../domain/contracts/knowledge-context.contract';

@Injectable()
export class KnowledgeContextAdapter extends KnowledgeContextContract {
  constructor(@Optional() private readonly retrieval?: KnowledgeRetrievalService) {
    super();
  }

  async buildContext(input?: ContextInput): Promise<string> {
    return (await this.prepareContext(input)).context;
  }

  override async prepareContext(input?: ContextInput): Promise<PreparedKnowledgeContext> {
    if (!input) return { context: '', citations: [] };
    const signal = input.abortSignal ?? new AbortController().signal;
    signal.throwIfAborted();
    if (!this.retrieval || !input.projectId) return { context: '', citations: [] };
    if (!(await this.retrieval.isKnowledgeInjectionEnabled(input.agentId))) return { context: '', citations: [] };
    signal.throwIfAborted();
    const result = await this.retrieval.retrieveForAgent({
      agentId: input.agentId,
      projectId: input.projectId,
      query: input.query,
    });
    signal.throwIfAborted();
    return result.citations.length ? this.retrieval.prepareContext(result) : { context: '', citations: [] };
  }
}
