import { Injectable, Optional } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { type KnowledgeRetrievalResult, KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { type ContextInput, KnowledgeContextContract, type PreparedKnowledgeContext } from '../../domain/contracts/knowledge-context.contract';

@Injectable()
export class KnowledgeContextAdapter extends KnowledgeContextContract {
  constructor(
    @Optional() private readonly retrieval?: KnowledgeRetrievalService,
    @Optional() private readonly cognitiveCoordinator?: CognitiveRuntimeTurnCoordinator,
  ) {
    super();
  }

  async buildContext(input?: ContextInput): Promise<string> {
    const prepared = await this.prepareContext(input);
    return prepared.context;
  }

  override async prepareContext(input?: ContextInput): Promise<PreparedKnowledgeContext> {
    if (!input || !this.retrieval || !input.projectId) return { context: '', citations: [] };

    const enabled = await this.retrieval.isKnowledgeInjectionEnabled(input.agentId);
    if (!enabled) return { context: '', citations: [] };

    const result = await this.retrieval.retrieveForAgent({ agentId: input.agentId, projectId: input.projectId, query: input.query });
    if (result.citations.length === 0) return { context: '', citations: [] };

    const gated = await this.gateViaCoordinator(input.agent, result);
    return this.retrieval.prepareContext(gated ?? result);
  }

  /**
   * Runs the `knowledge_gate` cognitive-runtime decision (System 1) so an agent configured with a
   * decision model can choose which retrieved chunks actually enter generative context, ahead of
   * tool/agent resolution (see `CognitiveRuntimeTurnCoordinator`'s docstring for why this domain is
   * decided here instead of inside `prepareTurn`'s own ordered-domain loop for the main turn).
   * Optional and best-effort: without a coordinator, an agent, or a materialized decision, every
   * retrieved chunk is kept — this never blocks knowledge injection.
   */
  private async gateViaCoordinator(agent: AgentEntity | undefined, result: KnowledgeRetrievalResult): Promise<KnowledgeRetrievalResult | null> {
    if (!this.cognitiveCoordinator || !agent || !this.cognitiveCoordinator.shouldParticipate(agent)) return null;

    const knowledgeCandidates = result.citations.map((citation) => ({
      chunkId: citation.chunkId,
      score: citation.score,
      sourceTitle: citation.sourceTitle,
    }));
    const prepared = await this.cognitiveCoordinator.prepareTurn({
      agent,
      availableTools: [],
      toolPermissionCount: 0,
      knowledgeCandidates,
    });
    if (!prepared.gatedKnowledgeChunkIds) return null;

    const selected = new Set(prepared.gatedKnowledgeChunkIds);
    return { ...result, citations: result.citations.filter((citation) => selected.has(String(citation.chunkId))) };
  }
}
