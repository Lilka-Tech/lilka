import { describe, expect, test } from 'bun:test';
import {
  decisionHasAuthority,
  hasDecisionCapabilities,
  isDecisionLed,
  isDecisionOnly,
  permitsGenerativeExecution,
} from '@/server/lilka/cognitive-runtime/domain/services/execution-strategy';
import { migrateLegacyComposition } from '@/server/lilka/cognitive-runtime/domain/services/legacy-composition';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';

const decisionId = '10000000-0000-4000-8000-000000000001';
const modelId = '10000000-0000-4000-8000-000000000002';
const model2 = '10000000-0000-4000-8000-000000000003';

describe('COMP-01/02/04 composition authority', () => {
  test('all four provenance labels allow the same edited primary and routes', () => {
    for (const preset of Object.values(ExecutionStrategy)) {
      const agent = {
        cognitivePolicy: CognitivePolicySchema.parse({
          version: 1,
          preset,
          controller: 'closed',
          routes: { loop: { engines: [{ kind: 'decision', id: decisionId }] } },
        }),
      };
      expect(isDecisionLed(agent)).toBe(true);
      expect(isDecisionOnly(agent)).toBe(true);
      expect(permitsGenerativeExecution(agent)).toBe(false);
      agent.cognitivePolicy.routes.generation = { ...agent.cognitivePolicy.routes.loop!, engines: [{ kind: 'model', id: modelId }] };
      expect(isDecisionLed(agent)).toBe(true);
      expect(isDecisionOnly(agent)).toBe(false);
      expect(permitsGenerativeExecution(agent)).toBe(true);
      delete agent.cognitivePolicy.routes.generation;
      expect(isDecisionOnly(agent)).toBe(true);
    }
  });

  test('migration retains configured engine order and observational decision authority', () => {
    const cognitivePolicy = migrateLegacyComposition({
      model: { id: modelId },
      fallbackModelIds: [model2],
      decisionModelId: decisionId,
      decisionMode: DecisionMode.SHADOW,
      executionStrategy: ExecutionStrategy.SYSTEM_2_FIRST,
    });
    expect(cognitivePolicy.routes.loop?.engines).toEqual([
      { kind: 'model', id: modelId },
      { kind: 'model', id: model2 },
    ]);
    expect(cognitivePolicy.routes.tool_selection?.engines).toEqual([{ kind: 'decision', id: decisionId }]);
    expect(cognitivePolicy.decisionParticipation).toBe('shadow');
    expect(decisionHasAuthority({ cognitivePolicy })).toBe(false);
    expect(hasDecisionCapabilities({ cognitivePolicy })).toBe(true);
    expect(cognitivePolicy.routes.generation).toBeUndefined();
  });

  test('migration never fills an absent capability or rewrites an edited composition', () => {
    const missing = migrateLegacyComposition({ executionStrategy: ExecutionStrategy.SYSTEM_2_ONLY });
    expect(missing.routes.loop?.engines).toEqual([]);
    const custom = CognitivePolicySchema.parse({
      version: 1,
      controller: 'closed',
      routes: { loop: { engines: [{ kind: 'decision', id: decisionId }] } },
      memory: { retrieval: false, scopes: [], writeMode: 'disabled' },
    });
    expect(migrateLegacyComposition({ cognitivePolicy: custom, model: { id: modelId } })).toEqual(custom);
  });
});
