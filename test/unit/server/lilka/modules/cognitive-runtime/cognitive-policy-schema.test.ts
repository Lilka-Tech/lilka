import { describe, expect, it } from 'bun:test';
import {
  COGNITIVE_OPERATION_REQUIREMENTS,
  CognitivePolicySchema,
  CognitiveRouteSchema,
} from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

const decision = { kind: 'decision', id: '00000000-0000-4000-8000-000000000001' } as const;
const firstModel = { kind: 'model', id: '00000000-0000-4000-8000-000000000002' } as const;
const secondModel = { kind: 'model', id: '00000000-0000-4000-8000-000000000003' } as const;
const base = { version: 1, controller: 'closed' } as const;

describe('CognitivePolicy v1 contract (CRU-02/03/05/06/08)', () => {
  it('materializes inspectable defaults without enabling a missing operation (CRU-06)', () => {
    expect(CognitivePolicySchema.parse(base)).toEqual({
      ...base,
      routes: {},
      deniedEngines: [],
      toolFilter: { denied: [], allowed: [] },
      memory: {
        retrieval: true,
        scopes: ['user', 'project'],
        selectionFallback: 'retrieval_order',
        writeMode: 'tools',
        maxResults: 6,
      },
      knowledge: { retrieval: true, selectionFallback: 'retrieval_order' },
      children: { namedPolicy: 'own', dynamicPolicy: 'inherit_snapshot' },
    });
  });

  it('retains each preset as provenance without rewriting customized engine order (CRU-02/03)', () => {
    for (const preset of Object.values(ExecutionStrategy)) {
      const policy = CognitivePolicySchema.parse({ ...base, preset, routes: { generation: { engines: [secondModel, firstModel] } } });
      expect(policy.preset).toBe(preset);
      expect(policy.controller).toBe('closed');
      expect(policy.routes.generation?.engines).toEqual([secondModel, firstModel]);
      expect(policy.routes.loop).toBeUndefined();
    }
  });

  it('requires explicit fallback triggers and bounds retries by default (CRU-06/07)', () => {
    expect(CognitiveRouteSchema.parse({ engines: [firstModel, secondModel] })).toEqual({
      engines: [firstModel, secondModel],
      fallbackOn: [],
      onUnsupported: 'error',
      timeoutMs: 30_000,
      maxRetries: 0,
      preferSpeculativeFanOut: true,
    });
    const route = CognitiveRouteSchema.parse({ engines: [], onUnsupported: 'skip', fallbackOn: ['unsupported', 'timeout'] });
    expect(route.engines).toEqual([]);
    expect(route.onUnsupported).toBe('skip');
    expect(route.fallbackOn).toEqual(['unsupported', 'timeout']);
    expect(route.minConfidence).toBeUndefined();
  });

  it('round-trips distinct references with the same adapter and shares engines across operations (CRU-08)', () => {
    const policy = CognitivePolicySchema.parse({
      ...base,
      routes: { loop: { engines: [decision] }, generation: { engines: [firstModel, secondModel] }, coding: { engines: [secondModel] } },
    });
    const reloaded = CognitivePolicySchema.parse(JSON.parse(JSON.stringify(policy)));
    expect(reloaded).toEqual(policy);
    expect(reloaded.routes.generation?.engines).toEqual([firstModel, secondModel]);
    expect(reloaded.routes.coding?.engines).toEqual([secondModel]);
  });

  it('identifies a denied fallback by operation and engine before execution (CRU-05)', () => {
    const result = CognitivePolicySchema.safeParse({
      ...base,
      deniedEngines: [secondModel],
      routes: { coding: { engines: [firstModel, secondModel], fallbackOn: ['error'] } },
    });
    expect(result.success).toBe(false);
    if (result.success) throw new Error('Denied fallback was accepted');
    expect(result.error.issues).toContainEqual(
      expect.objectContaining({ path: ['routes', 'coding', 'engines', 1], message: `Engine model:${secondModel.id} is denied for operation coding` }),
    );
  });

  it('rejects duplicate references within a route and within the deny list (CRU-05)', () => {
    for (const input of [
      { ...base, routes: { loop: { engines: [decision, decision] } } },
      { ...base, deniedEngines: [firstModel, firstModel] },
    ]) {
      const result = CognitivePolicySchema.safeParse(input);
      expect(result.success).toBe(false);
      if (result.success) throw new Error('Duplicate engine was accepted');
      expect(result.error.issues.some((issue) => issue.message.includes('Duplicate engine'))).toBe(true);
    }
  });

  it('keeps engine identity qualified by kind when IDs happen to match (CRU-08)', () => {
    const sameIdModel = { ...decision, kind: 'model' };
    const policy = CognitivePolicySchema.parse({ ...base, deniedEngines: [sameIdModel], routes: { loop: { engines: [decision] } } });
    expect(policy.routes.loop?.engines).toEqual([decision]);
    expect(policy.deniedEngines).toEqual([sameIdModel]);
  });

  it('rejects malformed references and unknown fields instead of silently dropping configuration (CRU-05/08)', () => {
    for (const input of [
      { ...base, version: 2 },
      { ...base, controller: 'automatic' },
      { ...base, preset: 'system_3_first' },
      { ...base, routes: { imagination: { engines: [firstModel] } } },
      { ...base, routes: { generation: { engines: [{ kind: 'vendor', id: firstModel.id }] } } },
      { ...base, routes: { generation: { engines: [{ ...firstModel, id: 'unresolved-model-name' }] } } },
      { ...base, routes: { generation: { engines: [{ ...firstModel, apiKey: 'must-not-persist' }] } } },
      { ...base, routes: { generation: { engines: [firstModel], hiddenFallback: true } } },
      { ...base, memory: { hiddenModel: firstModel.id } },
      { ...base, knowledge: { hiddenModel: firstModel.id } },
      { ...base, children: { hiddenModel: firstModel.id } },
      { ...base, hiddenFallback: true },
    ]) {
      expect(CognitivePolicySchema.safeParse(input).success).toBe(false);
    }
  });

  it('validates finite deadline, retry and confidence bounds (CRU-05)', () => {
    for (const tuning of [
      { timeoutMs: 99 },
      { timeoutMs: 300_001 },
      { timeoutMs: 1_000.5 },
      { timeoutMs: Number.POSITIVE_INFINITY },
      { maxRetries: -1 },
      { maxRetries: 6 },
      { maxRetries: 0.5 },
      { minConfidence: -0.01 },
      { minConfidence: 1.01 },
      { minConfidence: Number.NaN },
    ]) {
      expect(CognitiveRouteSchema.safeParse({ engines: [decision], ...tuning }).success).toBe(false);
    }
    expect(CognitiveRouteSchema.parse({ engines: [decision], timeoutMs: 100, maxRetries: 0, minConfidence: 0 }).minConfidence).toBe(0);
    expect(CognitiveRouteSchema.parse({ engines: [decision], timeoutMs: 300_000, maxRetries: 5, minConfidence: 1 }).timeoutMs).toBe(300_000);
  });

  it('rejects cancellation as a fallback trigger and repeated trigger entries (CRU-07/13)', () => {
    for (const fallbackOn of [['cancelled'], ['error', 'error']]) {
      expect(CognitiveRouteSchema.safeParse({ engines: [firstModel, secondModel], fallbackOn }).success).toBe(false);
    }
    const fallbackOn = ['error', 'timeout', 'low_confidence', 'invalid_decision', 'stale', 'unsupported'];
    expect(CognitiveRouteSchema.parse({ engines: [firstModel, secondModel], fallbackOn }).fallbackOn).toEqual(fallbackOn);
  });

  it('preserves explicit empty memory, disabled writes and context failure behavior (CRU-16/17/20)', () => {
    const policy = CognitivePolicySchema.parse({
      ...base,
      memory: { retrieval: false, scopes: [], selectionFallback: 'error', writeMode: 'disabled', maxResults: 0 },
      knowledge: { retrieval: false, selectionFallback: 'skip' },
    });
    expect(policy.memory).toEqual({ retrieval: false, scopes: [], selectionFallback: 'error', writeMode: 'disabled', maxResults: 0 });
    expect(policy.knowledge).toEqual({ retrieval: false, selectionFallback: 'skip' });
    for (const memory of [{ scopes: ['session'] }, { scopes: ['user', 'user'] }, { maxResults: -1 }, { maxResults: 101 }, { maxResults: 1.5 }]) {
      expect(CognitivePolicySchema.safeParse({ ...base, memory }).success).toBe(false);
    }
  });

  it('cannot silently switch saved children to inherited policy (CRU-22)', () => {
    expect(CognitivePolicySchema.safeParse({ ...base, children: { namedPolicy: 'inherit_snapshot' } }).success).toBe(false);
    expect(CognitivePolicySchema.safeParse({ ...base, children: { dynamicPolicy: 'automatic' } }).success).toBe(false);
  });

  it('states capability alternatives for every operation without vendor-specific requirements (CRU-04/05)', () => {
    expect(COGNITIVE_OPERATION_REQUIREMENTS).toEqual({
      loop: ['selection', 'generation'],
      reasoning: ['reasoning'],
      generation: ['generation'],
      coding: ['coding'],
      tool_selection: ['selection'],
      tool_arguments: ['selection', 'generation'],
      memory_selection: ['selection', 'ranking'],
      memory_write: ['generation'],
      knowledge_selection: ['selection', 'ranking'],
      context_selection: ['selection', 'ranking'],
      subagent_selection: ['selection'],
      workflow_transition: ['selection'],
    });
  });
});
