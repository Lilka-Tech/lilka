import { Injectable, Optional } from '@nestjs/common';
import { CognitiveRuntimeTurnCoordinator } from '@/server/lilka/cognitive-runtime/application/services/cognitive-runtime-turn-coordinator.service';
import { DecisionTelemetryService } from '@/server/lilka/cognitive-runtime/application/services/decision-telemetry.service';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import type { MemoryScopeCandidate } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';
import type { MemoryContextBundle, MemoryScopeContext } from '@/server/lilka/memories/domain/services/memory-context.types';
import { BuildMemoryContextUseCase } from '@/server/lilka/memories/domain/use-cases/build-memory-context.use-case';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { MemoryContextContract } from '../../domain/contracts/memory-context.contract';

@Injectable()
export class MemoryContextAdapter implements MemoryContextContract {
  constructor(
    private readonly buildMemoryContextUseCase: BuildMemoryContextUseCase,
    @Optional() private readonly coordinator?: CognitiveRuntimeTurnCoordinator,
    @Optional() private readonly telemetry?: DecisionTelemetryService,
  ) {}

  async buildContext(input: Parameters<MemoryContextContract['buildContext']>[0]): Promise<MemoryContextBundle> {
    const policy = input.agent?.cognitivePolicy;
    if (!policy) return this.buildMemoryContextUseCase.execute(input);
    input.abortSignal?.throwIfAborted();
    const settings = policy.memory;
    if (!settings.retrieval || settings.scopes.length === 0 || settings.maxResults === 0) {
      await this.record(input, 'skipped', !settings.retrieval ? 'retrieval_disabled' : settings.scopes.length === 0 ? 'scopes_empty' : 'max_results_zero');
      return {};
    }
    const bundle = await this.buildMemoryContextUseCase.execute({
      ...input,
      userProfileId: settings.scopes.includes(MemoryScopeType.USER) ? input.userProfileId : null,
      projectId: settings.scopes.includes(MemoryScopeType.PROJECT) ? input.projectId : null,
      preserveEntries: true,
    });
    input.abortSignal?.throwIfAborted();
    const candidates: MemoryScopeCandidate[] = [bundle.userMemory, bundle.projectMemory]
      .filter((scope): scope is MemoryScopeContext => !!scope)
      .map((scope) => ({
        scope: scope.scopeType === MemoryScopeType.USER ? 'USER' : 'PROJECT',
        authorized: true,
        entries: scope.entries.map((entry) => ({
          id: entry.id,
          title: entry.title,
          summary: entry.content.slice(0, 2_000),
        })),
      }));
    if (!candidates.some((scope) => scope.entries?.length)) {
      await this.record(input, 'skipped', bundle.warnings?.length ? 'retrieval_unavailable' : 'no_candidates');
      if (bundle.warnings?.length && settings.selectionFallback === 'error')
        throw new CognitiveOperationUnsupportedError('memory_selection', 'retrieval_unavailable');
      return bundle;
    }
    let selected: string[] | undefined;
    let failureReason = 'selection_route_missing';
    if (policy.routes.memory_selection?.engines.length && this.coordinator && input.agent) {
      try {
        const result = await this.coordinator.prepareTurn({
          agent: input.agent,
          domains: ['memory_routing'],
          goal: input.query,
          availableTools: [],
          toolPermissionCount: 0,
          memoryCandidates: candidates,
          abortSignal: input.abortSignal,
          traceId: input.traceId,
        });
        selected = result.gatedMemoryEntryIds;
        failureReason = result.unsupportedReason ?? 'selection_unavailable';
      } catch (error) {
        input.abortSignal?.throwIfAborted();
        if (!(error instanceof CognitiveOperationUnsupportedError)) throw error;
        failureReason = error.reason;
      }
    }
    input.abortSignal?.throwIfAborted();
    if (selected === undefined) {
      const fallback = settings.selectionFallback;
      await this.record(input, fallback === 'error' ? 'rejected' : fallback === 'skip' ? 'skipped' : 'fallback', failureReason, fallback);
      if (fallback === 'error') throw new CognitiveOperationUnsupportedError('memory_selection', failureReason);
      selected = fallback === 'skip' ? [] : candidates.flatMap((scope) => scope.entries?.map((entry) => entry.id) ?? []);
    }
    const ids = new Set(selected.slice(0, settings.maxResults));
    const filtered: MemoryContextBundle = bundle.warnings ? { warnings: bundle.warnings } : {};
    for (const key of ['userMemory', 'projectMemory'] as const) {
      const scope = bundle[key];
      if (!scope) continue;
      const entries = scope.entries.filter((entry) => ids.has(entry.id));
      if (entries.length) filtered[key] = { ...scope, profile: undefined, entries };
    }
    await this.record(input, 'completed', 'context_selected', `${ids.size} memory entries`);
    return filtered;
  }

  private record(
    input: Parameters<MemoryContextContract['buildContext']>[0],
    outcome: 'skipped' | 'fallback' | 'rejected' | 'completed',
    reason: string,
    summary?: string,
  ) {
    return this.telemetry?.recordCognitiveOperation({
      traceId: input.traceId,
      operation: 'memory_selection',
      source: 'explicit',
      outcome,
      reason,
      summary,
    });
  }
}
