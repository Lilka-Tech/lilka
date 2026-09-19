import { Injectable, Optional } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import {
  CognitiveRuntimeTurnCoordinator,
  type TurnPrepareResult,
} from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { type KnowledgeRetrievalResult, KnowledgeRetrievalService } from '@/server/lilka/knowledge-labs/domain/services/knowledge-retrieval.service';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { isSystem2Forbidden, System1OnlyUnsupportedError } from '@/server/shared/modules/ai/system2-execution-policy';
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

    const signal = input.abortSignal ?? new AbortController().signal;
    signal.throwIfAborted();
    const enabled = await this.retrieval.isKnowledgeInjectionEnabled(input.agentId);
    signal.throwIfAborted();
    if (!enabled) return { context: '', citations: [] };

    const result = await this.retrieval.retrieveForAgent({ agentId: input.agentId, projectId: input.projectId, query: input.query });
    signal.throwIfAborted();
    if (result.citations.length === 0) return { context: '', citations: [] };

    const gated = await this.gateViaCoordinator(input.agent, result, input.query, signal);
    signal.throwIfAborted();
    return this.retrieval.prepareContext(gated ?? result);
  }

  /** An enabled closed-world gate must materialize a selection before context is exposed. */
  private async gateViaCoordinator(
    agent: AgentEntity | undefined,
    result: KnowledgeRetrievalResult,
    query: string,
    abortSignal: AbortSignal,
  ): Promise<KnowledgeRetrievalResult | null> {
    const closed = isSystem2Forbidden() || agent?.executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY;
    if (!this.isKnowledgeGateEnabled(agent)) return null;
    const gateAgent = this.resolveGateAgent(agent, closed);
    if (!gateAgent || !this.cognitiveCoordinator) return null;

    const knowledgeCandidates = result.citations.map((citation) => ({
      chunkId: citation.chunkId,
      score: citation.score,
      sourceTitle: citation.sourceTitle,
    }));
    const prepared = await this.cognitiveCoordinator.prepareTurn({
      agent: gateAgent,
      goal: query,
      abortSignal,
      constraints: closed ? { allowSystem2: false } : undefined,
      availableTools: [],
      toolPermissionCount: 0,
      knowledgeCandidates,
    });
    abortSignal.throwIfAborted();
    return this.materializeKnowledge(result, prepared, closed);
  }

  private materializeKnowledge(result: KnowledgeRetrievalResult, prepared: TurnPrepareResult, closed: boolean): KnowledgeRetrievalResult | null {
    if (closed && (prepared.unsupportedReason || !prepared.gatedKnowledgeChunkIds)) {
      throw new System1OnlyUnsupportedError(prepared.unsupportedReason ?? 'knowledge_selection_unavailable');
    }
    if (!prepared.gatedKnowledgeChunkIds) return null;

    const selected = new Set(prepared.gatedKnowledgeChunkIds);
    return { ...result, citations: result.citations.filter((citation) => selected.has(String(citation.chunkId))) };
  }

  private resolveGateAgent(agent: AgentEntity | undefined, closed: boolean): AgentEntity | null {
    if (
      !agent ||
      !this.cognitiveCoordinator ||
      !this.cognitiveCoordinator.shouldParticipate(agent) ||
      (closed && agent.decisionMode !== DecisionMode.AUTHORITY)
    ) {
      if (closed) throw new System1OnlyUnsupportedError('system_1_unavailable');
      return null;
    }

    return closed ? { ...agent, decisionPolicy: { ...agent.decisionPolicy, enabledDomains: ['knowledge_gate'] } } : agent;
  }

  private isKnowledgeGateEnabled(agent: AgentEntity | undefined): boolean {
    const enabledDomains = agent?.decisionPolicy?.enabledDomains;
    // Disabling this domain retains the authorized deterministic retrieval policy.
    return !enabledDomains || enabledDomains.length === 0 || enabledDomains.includes('knowledge_gate');
  }
}
