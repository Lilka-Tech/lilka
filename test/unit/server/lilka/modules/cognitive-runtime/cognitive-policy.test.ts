import { describe, expect, it } from 'bun:test';
import { createCognitivePreset, resolveCognitivePolicy, resolveCognitiveRoute } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { DecisionMode } from '@/server/shared/enums/cognitive-runtime/decision-mode.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

const model = { kind: 'model' as const, id: '10000000-0000-4000-8000-000000000001' };
const otherModel = { kind: 'model' as const, id: '10000000-0000-4000-8000-000000000002' };
const decision = { kind: 'decision' as const, id: '20000000-0000-4000-8000-000000000001' };

describe('CRU-01/02/03 legacy and preset policy resolution', () => {
  it('inspects legacy model and fallback order without mutating the Agent', () => {
    const agent = { model: { id: model.id }, fallbackModelIds: [otherModel.id], decisionMode: DecisionMode.NONE };
    const before = JSON.stringify(agent);
    const resolved = resolveCognitivePolicy(agent);
    expect(resolved.source).toBe('legacy');
    expect(resolved.policy.preset).toBe(ExecutionStrategy.SYSTEM_2_ONLY);
    expect(resolved.policy.routes.generation?.engines).toEqual([model, otherModel]);
    expect(resolved.policy.routes.tool_selection).toBeUndefined();
    expect(JSON.stringify(agent)).toBe(before);
  });

  it('keeps legacy shadow participation visible without granting authority', () => {
    const resolved = resolveCognitivePolicy({ model: { id: model.id }, decisionModelId: decision.id, decisionMode: DecisionMode.SHADOW });
    expect(resolved.source).toBe('legacy');
    expect(resolved.policy.preset).toBe(ExecutionStrategy.SYSTEM_2_FIRST);
    expect(resolved.decisionMode).toBe(DecisionMode.SHADOW);
    expect(resolved.policy.controller).toBe('generative');
    expect(resolved.policy.routes.tool_selection?.engines).toEqual([decision]);
  });

  it('preserves legacy disabled domains and effective thresholds/deadlines', () => {
    const resolved = resolveCognitivePolicy({
      model: { id: model.id },
      decisionModelId: decision.id,
      decisionMode: DecisionMode.AUTHORITY,
      decisionPolicy: {
        enabledDomains: ['knowledge_gate'],
        thresholds: { default: 0.8, knowledge_gate: 0.9 },
        inlineTimeoutMs: 1200,
        maxStaleRetries: 2,
        preferSpeculativeFanOut: false,
      },
    });
    expect(resolved.policy.routes.tool_selection).toBeUndefined();
    expect(resolved.policy.routes.knowledge_selection).toMatchObject({
      engines: [decision],
      minConfidence: 0.9,
      timeoutMs: 1200,
      maxRetries: 2,
      preferSpeculativeFanOut: false,
    });
  });

  it('preserves legacy configured execution sequence before old model fields', () => {
    const acp = { type: 'acp' as const, id: '30000000-0000-4000-8000-000000000001' };
    const legacy = { executionSequence: [acp, { type: 'model' as const, id: otherModel.id }], model: { id: model.id } };
    const original = structuredClone(legacy);
    const resolved = resolveCognitivePolicy(legacy);
    expect(resolved.source).toBe('legacy');
    expect(resolved.policy.routes.loop?.engines).toEqual([{ kind: 'acp', id: acp.id }, otherModel]);
    // Inspection must not advertise a helper unavailable to the ACP controller.
    expect(resolved.policy.routes.generation).toBeUndefined();
    expect(legacy).toEqual(original);
  });

  it('retains invalid legacy closed-only intent for explicit failure instead of enabling generation', () => {
    const resolved = resolveCognitivePolicy({ executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY, model: { id: model.id } });
    expect(resolved.policy.controller).toBe('closed');
    expect(resolved.policy.routes.generation).toBeUndefined();
    expect(resolved.policy.routes.loop?.engines).toEqual([]);
    expect(resolved.diagnostics).toContain('Closed control requires a configured decision engine with authority.');
  });

  it.each([
    [ExecutionStrategy.SYSTEM_2_ONLY, 'generative', false, true],
    [ExecutionStrategy.SYSTEM_2_FIRST, 'generative', true, true],
    [ExecutionStrategy.SYSTEM_1_FIRST, 'closed', true, true],
    [ExecutionStrategy.SYSTEM_1_ONLY, 'closed', true, false],
  ] as const)('expands %s into executable routes', (preset, controller, hasDecision, hasGeneration) => {
    const policy = createCognitivePreset(preset, { generationEngines: [model], decisionEngine: decision });
    expect(policy.preset).toBe(preset);
    expect(policy.controller).toBe(controller);
    expect(Boolean(policy.routes.tool_selection)).toBe(hasDecision);
    expect(Boolean(policy.routes.generation)).toBe(hasGeneration);
    expect(policy.routes.loop?.engines).toEqual([controller === 'closed' ? decision : model]);
  });

  it('does not substitute legacy engines into a custom policy with a missing operation', () => {
    const policy = createCognitivePreset(ExecutionStrategy.SYSTEM_2_ONLY, { generationEngines: [otherModel] });
    delete policy.routes.coding;
    delete policy.preset;
    const resolved = resolveCognitivePolicy({
      cognitivePolicy: policy,
      model: { id: model.id },
      decisionModelId: decision.id,
      decisionMode: DecisionMode.AUTHORITY,
    });
    expect(resolved.source).toBe('explicit');
    expect(resolved.policy.preset).toBeUndefined();
    expect(resolveCognitiveRoute(resolved, 'generation')?.engines).toEqual([otherModel]);
    expect(resolveCognitiveRoute(resolved, 'coding')).toBeUndefined();
    expect(resolveCognitiveRoute(resolved, 'tool_selection')).toBeUndefined();
  });

  it('null restores the preserved legacy configuration and leaves the explicit policy independent', () => {
    const legacy = { model: { id: model.id }, cognitivePolicy: null };
    const first = resolveCognitivePolicy(legacy);
    first.policy.routes.generation!.engines.length = 0;
    expect(resolveCognitivePolicy(legacy).policy.routes.generation?.engines).toEqual([model]);
    expect(resolveCognitivePolicy(legacy).source).toBe('legacy');
  });

  it('never enables all operations merely because the preset marker says system 2 only', () => {
    const policy = createCognitivePreset(ExecutionStrategy.SYSTEM_2_ONLY, { generationEngines: [model] });
    policy.routes.generation!.engines = [otherModel];
    const resolved = resolveCognitivePolicy({ cognitivePolicy: policy });
    expect(resolved.policy.routes.generation?.engines).toEqual([otherModel]);
  });
});

it('does not advertise ACP auxiliary operations or a nonexistent S1 First escalation', () => {
  const policy = createCognitivePreset(ExecutionStrategy.SYSTEM_1_FIRST, {
    generationEngines: [{ kind: 'acp', id: '11111111-1111-4111-8111-111111111111' as never }],
    decisionEngine: { kind: 'decision', id: '22222222-2222-4222-8222-222222222222' as never },
  });
  expect(policy.routes.loop?.escalateTo).toBeUndefined();
  expect(policy.routes.tool_arguments?.escalateTo).toBeUndefined();
  expect(policy.routes.reasoning).toBeUndefined();
  expect(policy.routes.generation).toBeUndefined();
  expect(policy.routes.coding).toBeUndefined();
  expect(policy.routes.memory_write).toBeUndefined();
});

it('builds closed model presets without inventing confidence and preserves old defaults without capability metadata', () => {
  for (const preset of [ExecutionStrategy.SYSTEM_1_ONLY, ExecutionStrategy.SYSTEM_1_FIRST, ExecutionStrategy.SYSTEM_2_FIRST]) {
    const configured = createCognitivePreset(preset, { generationEngines: [model], decisionEngine: model, decisionSupportsConfidence: false });
    expect(configured.routes.tool_selection?.engines).toEqual([model]);
    expect(Object.values(configured.routes).every((route) => route.minConfidence === undefined)).toBe(true);
  }
  expect(createCognitivePreset(ExecutionStrategy.SYSTEM_1_ONLY, { generationEngines: [], decisionEngine: decision }).routes.loop?.minConfidence).toBe(0.7);
});

it('mixed ACP/model generative presets retain loop order without installing unsupported auxiliary routes', () => {
  const acp = { kind: 'acp' as const, id: '33333333-3333-4333-8333-333333333333' as const };
  for (const preset of [ExecutionStrategy.SYSTEM_2_ONLY, ExecutionStrategy.SYSTEM_2_FIRST]) {
    const configured = createCognitivePreset(preset, { generationEngines: [acp, model], decisionEngine: decision });
    expect(configured.routes.loop?.engines).toEqual([acp, model]);
    for (const operation of ['reasoning', 'generation', 'coding', 'memory_write'] as const) expect(configured.routes[operation]).toBeUndefined();
  }
  const closed = createCognitivePreset(ExecutionStrategy.SYSTEM_1_FIRST, { generationEngines: [acp, model], decisionEngine: decision });
  expect(closed.routes.generation?.engines).toEqual([model]);
  expect(closed.routes.loop?.escalateTo).toBe('generation');
});

it('gives model-backed closed decisions an editable inference deadline while preserving saved and legacy deadlines', () => {
  const generated = createCognitivePreset(ExecutionStrategy.SYSTEM_1_ONLY, { generationEngines: [], decisionEngine: model, decisionSupportsConfidence: false });
  expect(generated.routes.loop?.timeoutMs).toBe(30_000);
  expect(generated.routes.tool_selection?.timeoutMs).toBe(30_000);
  const custom = createCognitivePreset(ExecutionStrategy.SYSTEM_1_ONLY, {
    generationEngines: [],
    decisionEngine: model,
    decisionSupportsConfidence: false,
    decisionPolicy: { inlineTimeoutMs: 1500 },
  });
  expect(custom.routes.loop?.timeoutMs).toBe(1500);
  const legacy = resolveCognitivePolicy({
    executionStrategy: ExecutionStrategy.SYSTEM_1_ONLY,
    decisionModelId: decision.id,
    decisionMode: DecisionMode.AUTHORITY,
  });
  expect(legacy.policy.routes.loop?.timeoutMs).toBe(2000);
  generated.routes.loop!.timeoutMs = 900;
  expect(resolveCognitivePolicy({ cognitivePolicy: generated }).policy.routes.loop?.timeoutMs).toBe(900);
});
