import { Injectable } from '@nestjs/common';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import type { UUID } from '@/server/shared/types/uuid';
import { CognitiveContextSelectionContract, type ContextSelectionInput } from '../../domain/contracts/cognitive-context-selection.contract';
import type { PreparedKnowledgeContext } from '../../domain/contracts/knowledge-context.contract';

/** The optional second-stage selector cannot remove system instructions, capabilities or history. */
@Injectable()
export class CognitiveContextSelectionService extends CognitiveContextSelectionContract {
  constructor(
    private readonly coordinator: CognitiveRuntimeTurnCoordinator,
    private readonly telemetry: DecisionTelemetryService,
  ) {
    super();
  }

  async select(input: ContextSelectionInput): Promise<{ memoryContext: MemoryContextBundle; knowledge: PreparedKnowledgeContext }> {
    const route = input.agent.cognitivePolicy?.routes.context_selection;
    if (!route) return { memoryContext: input.memoryContext, knowledge: input.knowledge };
    input.abortSignal?.throwIfAborted();
    const memoryFragments = [input.memoryContext.userMemory, input.memoryContext.projectMemory].flatMap((scope) =>
      !scope
        ? []
        : [
            ...(scope.profile ? [{ id: `memory:${scope.profile.id}`, title: `${scope.scopeType} briefing`, content: scope.profile.content }] : []),
            ...scope.entries.map((entry) => ({ id: `memory:${entry.id}`, title: `${scope.scopeType}: ${entry.title}`, content: entry.content })),
          ],
    );
    // Legacy adapters can supply a rendered block without fragments. Keep it atomic rather than
    // parsing source text into purported provenance or silently discarding its citations.
    const knowledgeFragments = input.knowledge.fragments
      ? input.knowledge.fragments.items.map((fragment) => ({ id: `knowledge:${fragment.chunkId}`, title: 'Cited knowledge', content: fragment.context }))
      : input.knowledge.context
        ? [{ id: 'knowledge:context', title: 'Cited knowledge', content: input.knowledge.context }]
        : [];
    const fragments = [...memoryFragments, ...knowledgeFragments];
    if (!fragments.length) return { memoryContext: input.memoryContext, knowledge: input.knowledge };
    let selected: string[] | undefined;
    let reason = 'selection_route_missing';
    if (route.engines.length) {
      const result = await this.coordinator.prepareTurn({
        agent: input.agent,
        operationOverride: { domain: 'knowledge_gate', operation: 'context_selection' },
        goal: input.query,
        availableTools: [],
        toolPermissionCount: 0,
        traceId: input.traceId,
        abortSignal: input.abortSignal,
        knowledgeCandidates: fragments.map((fragment) => ({
          chunkId: fragment.id as UUID,
          sourceTitle: fragment.title,
          summary: fragment.content.slice(0, 2_000),
          score: 0,
        })),
      });
      selected = result.gatedKnowledgeChunkIds;
      reason = result.unsupportedReason ?? 'selection_unavailable';
    }
    input.abortSignal?.throwIfAborted();
    if (!selected) {
      await this.telemetry.recordCognitiveOperation({
        traceId: input.traceId,
        operation: 'context_selection',
        source: 'explicit',
        outcome: route.onUnsupported === 'skip' ? 'skipped' : 'rejected',
        reason,
      });
      if (route.onUnsupported !== 'skip') throw new CognitiveOperationUnsupportedError('context_selection', reason);
      selected = [];
    }
    const ids = new Set(selected);
    const memoryContext: MemoryContextBundle = input.memoryContext.warnings ? { warnings: input.memoryContext.warnings } : {};
    for (const key of ['userMemory', 'projectMemory'] as const) {
      const scope = input.memoryContext[key];
      if (!scope) continue;
      const profile = scope.profile && ids.has(`memory:${scope.profile.id}`) ? scope.profile : undefined;
      const entries = scope.entries.filter((entry) => ids.has(`memory:${entry.id}`));
      if (profile || entries.length) memoryContext[key] = { ...scope, profile, entries };
    }
    let knowledge: PreparedKnowledgeContext;
    if (input.knowledge.fragments) {
      const items = input.knowledge.fragments.items.filter((fragment) => ids.has(`knowledge:${fragment.chunkId}`));
      const kept = new Set(items.map((item) => item.chunkId));
      knowledge = {
        context: items.length ? input.knowledge.fragments.prefix + items.map((item) => item.context).join('') : '',
        citations: input.knowledge.citations.filter((citation) => kept.has(citation.chunkId)),
        fragments: { ...input.knowledge.fragments, items },
      };
    } else knowledge = ids.has('knowledge:context') ? input.knowledge : { context: '', citations: [] };
    return { memoryContext, knowledge };
  }
}
