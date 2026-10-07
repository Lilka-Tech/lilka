import { describe, expect, it } from 'bun:test';
import {
  needsSystemOneGraphRefresh,
  needsSystemOneLimitRefresh,
  refreshSystemOneDecisionGraphLimits,
} from '@/server/lilka/messages/domain/services/refresh-system-one-decision-graph-limits';
import {
  createIntentStepSystemOneGraphPreset,
  createLegacySystemOneGraphPreset,
  createSystemOneGraphPreset,
} from '@/server/lilka/messages/domain/services/system-one-graph-preset';

describe('refreshSystemOneDecisionGraphLimits', () => {
  it('replaces shipped legacy presets with the current default', () => {
    const legacy = createLegacySystemOneGraphPreset();
    const next = refreshSystemOneDecisionGraphLimits(legacy);
    expect(next.maxSteps).toBe(4096);
    const decision = next.nodes.find((node) => node.id === 'decision' && node.kind === 'decision');
    expect(decision?.kind === 'decision' && decision.questions[0]?.id).toBe('next_action');
    expect(next.revision).toBe(legacy.revision + 1);
  });

  it('replaces intent/step graphs with the single-question default', () => {
    const intentStep = createIntentStepSystemOneGraphPreset();
    const next = refreshSystemOneDecisionGraphLimits(intentStep);
    const decision = next.nodes.find((node) => node.id === 'decision' && node.kind === 'decision');
    expect(decision?.kind === 'decision' ? decision.questions.map((question) => question.id) : []).toEqual(['next_action']);
    expect(next.revision).toBe(intentStep.revision + 1);
  });

  it('only bumps budgets when the graph is already the new shape', () => {
    const current = { ...createSystemOneGraphPreset(), revision: 3, maxSteps: 12, maxProviderCalls: 48 };
    const next = refreshSystemOneDecisionGraphLimits(current);
    expect(next.maxSteps).toBe(4096);
    const decision = next.nodes.find((node) => node.id === 'decision' && node.kind === 'decision');
    expect(decision?.kind === 'decision' ? decision.questions.map((question) => question.id) : []).toEqual(['next_action']);
    expect(next.revision).toBe(4);
  });

  it('detects stale limits and intent/step shape', () => {
    expect(needsSystemOneLimitRefresh(createSystemOneGraphPreset())).toBe(false);
    expect(needsSystemOneLimitRefresh({ ...createSystemOneGraphPreset(), maxProviderCalls: 48 })).toBe(true);
    expect(needsSystemOneGraphRefresh(createIntentStepSystemOneGraphPreset())).toBe(true);
    expect(needsSystemOneGraphRefresh(createSystemOneGraphPreset())).toBe(false);
  });
});
