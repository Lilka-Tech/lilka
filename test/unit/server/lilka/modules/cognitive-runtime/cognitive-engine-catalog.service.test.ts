import { describe, expect, it } from 'bun:test';
import type { AcpProviderEntity } from '@/server/lilka/acps/domain/entities/acp-provider.entity';
import { CognitiveEngineCatalogService } from '@/server/lilka/cognitive-runtime/application/services/cognitive-engine-catalog.service';
import type { DecisionModelContract } from '@/server/lilka/cognitive-runtime/domain/contracts/decision-model.contract';
import type { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { createCognitivePreset } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { CognitivePolicySchema } from '@/server/lilka/cognitive-runtime/domain/types/cognitive-policy.types';
import { FakeDecisionModelAdapter } from '@/server/lilka/cognitive-runtime/outbound/adapters/fake-decision-model.adapter';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { DecisionBackendKind } from '@/server/shared/enums/cognitive-runtime/decision-backend-kind.enum';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';

const modelId = '00000000-0000-4000-8000-000000000001';
const decisionId = '00000000-0000-4000-8000-000000000002';
const acpId = '00000000-0000-4000-8000-000000000003';
const missingId = '00000000-0000-4000-8000-000000000004';
const modelRef = { kind: 'model', id: modelId } as const;
const decisionRef = { kind: 'decision', id: decisionId } as const;
const acpRef = { kind: 'acp', id: acpId } as const;

const model = {
  id: modelId,
  name: 'Generic local model',
  supportsTools: true,
  inputModalities: ['text', 'image'],
  provider: { name: 'arbitrary-provider', apiKey: 'secret-provider-key', authFields: [{ value: 'secret-field' }] },
} as ModelEntity;
const decisionModel = {
  id: decisionId,
  name: 'Closed selector',
  supportsSpeculativeFanOut: true,
  config: { token: 'secret-decision-config' },
} as DecisionModelEntity;
const acp = { id: acpId, name: 'External agent', command: 'agent', envData: { TOKEN: 'secret-acp-env' } } as AcpProviderEntity;

function catalog(
  options: {
    models?: ModelEntity[];
    decisions?: DecisionModelEntity[];
    acps?: AcpProviderEntity[];
    adapter?: DecisionModelContract | null;
    resolutionError?: boolean;
    apiKey?: string;
  } = {},
) {
  const adapter = options.adapter === undefined ? new FakeDecisionModelAdapter() : options.adapter;
  return new CognitiveEngineCatalogService(
    { find: async () => options.models ?? [model] } as never,
    { find: async () => options.acps ?? [acp] } as never,
    { find: async () => options.decisions ?? [decisionModel] } as never,
    {
      resolve: async () => {
        if (options.resolutionError) throw new Error('secret-provider-key');
        return adapter ? { entity: decisionModel, adapter, apiKey: 'apiKey' in options ? options.apiKey : 'secret-provider-key' } : null;
      },
    } as never,
  );
}

describe('engine catalog capabilities and policy diagnostics (CRU-04/05/06)', () => {
  it('S1OA-01 exposes a known provider context limit without losing confidence semantics', async () => {
    const adapter = new FakeDecisionModelAdapter();
    adapter.capabilities = () => ({
      protocolVersion: 'declared-v1',
      questionKinds: ['choice'],
      maxBatchSize: 4,
      maxContextTokens: 4096,
      confidence: { supported: true, semantics: 'calibrated' },
      speculativeFanOut: false,
    });
    const [descriptor] = await catalog({ models: [], acps: [], adapter }).list();
    expect(descriptor.decisionContract).toEqual({
      protocolVersion: 'declared-v1',
      questionKinds: ['choice'],
      maxBatchSize: 4,
      contextLimit: { status: 'known', tokens: 4096 },
      confidence: { supported: true, semantics: 'calibrated' },
      availability: 'available',
    });
  });
  it('projects exact model capabilities from adapter support and modality flags without provider secrets', async () => {
    const descriptors = await catalog().list();
    expect(descriptors.find((engine) => engine.ref.kind === 'model')).toEqual({
      ref: modelRef,
      name: 'Generic local model',
      capabilities: ['generation', 'reasoning', 'coding', 'selection', 'ranking', 'structured_output', 'vision', 'tool_calling'],
    });
    expect(JSON.stringify(descriptors)).not.toContain('secret-');
    expect(JSON.stringify(descriptors)).not.toContain('apiKey');
    expect(JSON.stringify(descriptors)).not.toContain('envData');
    expect(JSON.stringify(descriptors)).not.toContain('authFields');
  });

  it('does not infer tools, vision, confidence or fan-out from a model or provider name', async () => {
    const [descriptor] = await catalog({
      models: [{ ...model, name: 'Jev confidence vision tools', supportsTools: false, inputModalities: ['text'] }],
      decisions: [],
      acps: [],
    }).list();
    expect(descriptor.capabilities).toEqual(['generation', 'reasoning', 'coding', 'selection', 'ranking', 'structured_output']);
  });

  it('uses the installed decision adapter and configured fan-out flag without invoking inference', async () => {
    const [known] = await catalog({ models: [], acps: [] }).list();
    expect(known.capabilities).toEqual(['selection', 'structured_output', 'confidence', 'speculative_fan_out']);
    const [disabled] = await catalog({ models: [], acps: [], decisions: [{ ...decisionModel, supportsSpeculativeFanOut: false }] }).list();
    expect(disabled.capabilities).toEqual(['selection', 'structured_output', 'confidence']);
    const adapter: DecisionModelContract = {
      supportsSpeculativeFanOut: () => false,
      decide: async () => {
        throw new Error('Catalog must never invoke inference');
      },
    };
    const [unknown] = await catalog({ models: [], acps: [], adapter }).list();
    expect(unknown.capabilities).toEqual(['selection', 'structured_output']);
  });

  it('reports a missing Jev credential without claiming the engine is runnable or exposing configured secrets', async () => {
    const options = { models: [], acps: [], decisions: [{ ...decisionModel, backendKind: DecisionBackendKind.JEV }] };
    const [missing] = await catalog({ ...options, apiKey: '' }).list();
    expect(missing.unavailableReason).toBe('Add your TypeSafe API key in Console → Providers (typesafe), or set TYPESAFE_API_KEY on the server.');
    expect(missing.capabilities).toContain('selection');
    const [ready] = await catalog({ ...options, apiKey: 'controlled-test-secret' }).list();
    expect(ready.unavailableReason).toBeUndefined();
    expect(JSON.stringify(ready)).not.toContain('controlled-test-secret');
  });

  it('discloses the ACP external-loop boundary without advertising closed decision control', async () => {
    const descriptors = await catalog().list();
    expect(descriptors.find((engine) => engine.ref.kind === 'acp')).toEqual({
      ref: acpRef,
      name: 'External agent',
      capabilities: ['generation', 'reasoning', 'coding', 'external_loop'],
    });
  });

  it('reports unavailable configuration using stable reasons and no raw transport error', async () => {
    const descriptors = await catalog({
      models: [{ ...model, provider: undefined } as unknown as ModelEntity],
      acps: [{ ...acp, command: '' }],
      adapter: null,
    }).list();
    expect(descriptors.find((engine) => engine.ref.kind === 'model')?.unavailableReason).toBe('model_provider_missing');
    expect(descriptors.find((engine) => engine.ref.kind === 'decision')).toEqual({
      ref: decisionRef,
      name: 'Closed selector',
      capabilities: [],
      unavailableReason: 'decision_adapter_unavailable',
    });
    expect(descriptors.find((engine) => engine.ref.kind === 'acp')?.unavailableReason).toBe('acp_command_missing');
    const failed = await catalog({ models: [], acps: [], resolutionError: true }).list();
    expect(failed[0]?.unavailableReason).toBe('decision_adapter_unavailable');
    expect(JSON.stringify(failed)).not.toContain('secret-provider-key');
  });

  it('accepts a model in both closed and open roles and an ACP as a generative controller', async () => {
    for (const policy of [
      CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes: { loop: { engines: [modelRef] }, generation: { engines: [modelRef] } } }),
      CognitivePolicySchema.parse({
        version: 1,
        controller: 'generative',
        routes: { loop: { engines: [acpRef] }, knowledge_selection: { engines: [modelRef] } },
      }),
    ]) {
      expect(await catalog().inspect(policy)).toEqual([]);
    }
  });

  it('rejects auxiliary model routes that an external loop cannot invoke (CRU-05/06/27)', async () => {
    for (const operation of ['reasoning', 'generation', 'coding', 'memory_write']) {
      const policy = CognitivePolicySchema.parse({
        version: 1,
        controller: 'generative',
        routes: { loop: { engines: [acpRef, modelRef] }, [operation]: { engines: [modelRef] } },
      });
      expect(await catalog().inspect(policy)).toContainEqual({
        operation,
        code: 'COGNITIVE_OPERATION_UNSUPPORTED',
        message: `ACP controls its own loop and cannot apply an independent ${operation} route`,
      });
    }
  });

  it('identifies an unknown configured engine by operation and reference', async () => {
    const missing = { kind: 'model', id: missingId } as const;
    const policy = CognitivePolicySchema.parse({
      version: 1,
      controller: 'closed',
      routes: { loop: { engines: [decisionRef] }, coding: { engines: [missing] } },
    });
    expect(await catalog().inspect(policy)).toEqual([
      { operation: 'coding', engine: missing, code: 'COGNITIVE_ENGINE_NOT_FOUND', message: `Engine model:${missingId} configured for coding was not found` },
    ]);
  });

  it('rejects denied engines at inspection even when a caller bypassed initial schema validation', async () => {
    const policy = CognitivePolicySchema.parse({
      version: 1,
      controller: 'closed',
      routes: { loop: { engines: [decisionRef] }, generation: { engines: [modelRef] } },
    });
    policy.deniedEngines = [policy.routes.generation!.engines[0]];
    expect(await catalog().inspect(policy)).toEqual([
      { operation: 'generation', engine: modelRef, code: 'COGNITIVE_ENGINE_DENIED', message: `Engine model:${modelId} is denied for operation generation` },
    ]);
  });

  it('rejects incompatible controllers and private ACP fine-grained operations without a silent downgrade', async () => {
    const cases = [
      { controller: 'closed', operation: 'loop', engines: [acpRef] },
      { controller: 'generative', operation: 'loop', engines: [decisionRef] },
      { controller: 'generative', operation: 'tool_arguments', engines: [acpRef] },
      { controller: 'generative', operation: 'coding', engines: [acpRef] },
      { controller: 'generative', operation: 'generation', engines: [acpRef] },
      { controller: 'generative', operation: 'reasoning', engines: [acpRef] },
      { controller: 'closed', operation: 'coding', engines: [decisionRef] },
    ];
    for (const scenario of cases) {
      const policy = CognitivePolicySchema.parse({
        version: 1,
        controller: scenario.controller,
        routes: {
          loop: { engines: scenario.controller === 'closed' ? [decisionRef] : [modelRef] },
          [scenario.operation]: { engines: scenario.engines },
        },
      });
      const engine = scenario.engines[0];
      expect(await catalog().inspect(policy)).toEqual([
        {
          operation: scenario.operation,
          engine,
          code: 'COGNITIVE_CAPABILITY_UNSUPPORTED',
          message: `Engine ${engine.kind}:${engine.id} cannot perform ${scenario.operation} with ${scenario.controller} control`,
        },
      ]);
    }
  });

  it('diagnoses fine-grained action routes controlled by a different engine when ACP owns the loop', async () => {
    const policy = createCognitivePreset(ExecutionStrategy.SYSTEM_2_FIRST, { generationEngines: [acpRef], decisionEngine: decisionRef });
    expect((await catalog().inspect(policy)).map((diagnostic) => diagnostic.operation)).toEqual([
      'tool_selection',
      'tool_arguments',
      'subagent_selection',
      'workflow_transition',
    ]);
    const first = createCognitivePreset(ExecutionStrategy.SYSTEM_1_FIRST, { generationEngines: [acpRef], decisionEngine: decisionRef });
    expect(first.routes.generation).toBeUndefined();
    expect(await catalog().inspect(first)).toEqual([]);
  });

  it('rejects confidence thresholds on models instead of fabricating calibrated confidence', async () => {
    const policy = CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes: { loop: { engines: [modelRef], minConfidence: 0 } } });
    expect(await catalog().inspect(policy)).toEqual([
      {
        operation: 'loop',
        engine: modelRef,
        code: 'COGNITIVE_CONFIDENCE_UNSUPPORTED',
        message: `Engine model:${modelId} does not provide confidence required by loop`,
      },
    ]);
  });

  it('reports an unavailable adapter distinctly from a missing engine or incompatible capability', async () => {
    const policy = CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes: { loop: { engines: [decisionRef] } } });
    expect(await catalog({ adapter: null }).inspect(policy)).toEqual([
      {
        operation: 'loop',
        engine: decisionRef,
        code: 'COGNITIVE_ENGINE_UNAVAILABLE',
        message: `Engine decision:${decisionId} configured for loop is unavailable: decision_adapter_unavailable`,
      },
    ]);
  });

  it('reports a missing or empty mandatory loop while leaving optional operations disabled', async () => {
    for (const routes of [{}, { loop: { engines: [], onUnsupported: 'skip' } }]) {
      const policy = CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes });
      expect(await catalog().inspect(policy)).toEqual([
        { operation: 'loop', code: 'COGNITIVE_OPERATION_UNSUPPORTED', message: 'Operation loop has no configured engine' },
      ]);
    }
    const valid = CognitivePolicySchema.parse({ version: 1, controller: 'closed', routes: { loop: { engines: [decisionRef] } } });
    expect(await catalog().inspect(valid)).toEqual([]);
  });
});

it('treats the preset as provenance after custom escalation changes', async () => {
  const policy = CognitivePolicySchema.parse({
    version: 1,
    preset: ExecutionStrategy.SYSTEM_1_FIRST,
    controller: 'closed',
    routes: {
      loop: { engines: [decisionRef], fallbackOn: ['unsupported'], escalateTo: 'coding' },
      coding: { engines: [modelRef] },
    },
  });
  expect(policy.routes.generation).toBeUndefined();
  expect(await catalog().inspect(policy)).toEqual([]);
});
