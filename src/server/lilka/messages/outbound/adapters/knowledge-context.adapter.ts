import { Injectable, Optional } from '@nestjs/common';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeContextContract, type PreparedKnowledgeContext } from '../../domain/contracts/knowledge-context.contract';

@Injectable()
export class KnowledgeContextAdapter extends KnowledgeContextContract {
  constructor(
    private readonly retrieval: KnowledgeRetrievalService,
    @Optional() private readonly cognitiveCoordinator?: CognitiveRuntimeTurnCoordinator,
  ) {
    super();
  }

  async buildContext(input: { agentId: UUID; projectId?: UUID | null; query: string }): Promise<string> {
    const prepared = await this.prepareContext(input);
    return prepared.context;
  }

  override async prepareContext(input: { agentId: UUID; projectId?: UUID | null; query: string }): Promise<PreparedKnowledgeContext> {
    const enabled = await this.retrieval.isKnowledgeInjectionEnabled(input.agentId);
    if (!enabled || !input.projectId) {
      return { context: '', citations: [] };
    }

    const retrieval = await this.retrieval.retrieveForAgent({
      agentId: input.agentId,
      projectId: input.projectId,
      query: input.query,
    });

    if (retrieval.citations.length === 0) {
      return { context: '', citations: [] };
    }

    const citations = retrieval.citations
      .filter((citation) => citation.sourceVersionId)
      .map((citation) => ({
        chunkId: citation.chunkId,
        sourceId: citation.sourceId,
        sourceVersionId: citation.sourceVersionId as UUID,
        location: citation.location,
      }));

    const contentByChunk = new Map(retrieval.citations.map((citation) => [citation.chunkId, citation.content]));
    return {
      context: citations.map((item) => contentByChunk.get(item.chunkId) ?? '').filter(Boolean).join('\n\n'),
      citations,
    };
  }
}
