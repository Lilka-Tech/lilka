import { type DecisionGraphV1, DecisionGraphV1Schema } from '@/server/shared/types/decision-graph';
import { createSystemOneGraphPreset, isUpgradableSystemOnePreset, usesIntentStepDecisionGraph } from './system-one-graph-preset';

const TARGET_MAX = 4096;

export function needsSystemOneLimitRefresh(graph: DecisionGraphV1): boolean {
  return graph.maxSteps < TARGET_MAX || graph.maxProviderCalls < TARGET_MAX;
}

export function needsSystemOneGraphRefresh(graph: DecisionGraphV1): boolean {
  return needsSystemOneLimitRefresh(graph) || usesIntentStepDecisionGraph(graph);
}

/** Bumps shipped presets to the current default; otherwise only raises step/provider budgets. */
export function refreshSystemOneDecisionGraphLimits(graph: DecisionGraphV1): DecisionGraphV1 {
  const parsed = DecisionGraphV1Schema.parse(graph);
  if (isUpgradableSystemOnePreset(parsed) || usesIntentStepDecisionGraph(parsed)) {
    return {
      ...createSystemOneGraphPreset(),
      revision: parsed.revision + 1,
      defaultResponses: parsed.defaultResponses ?? [],
    };
  }
  return {
    ...parsed,
    revision: parsed.revision + 1,
    maxSteps: TARGET_MAX,
    maxProviderCalls: TARGET_MAX,
  };
}

export function tryRefreshSystemOneDecisionGraphLimits(raw: unknown): DecisionGraphV1 | null {
  const parsed = DecisionGraphV1Schema.safeParse(raw);
  if (!parsed.success || !needsSystemOneGraphRefresh(parsed.data)) return null;
  return refreshSystemOneDecisionGraphLimits(parsed.data);
}
