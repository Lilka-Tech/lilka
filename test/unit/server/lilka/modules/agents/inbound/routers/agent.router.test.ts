import { describe, expect, it } from 'bun:test';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { resolveEffectiveCognitivePolicy } from '@/server/shared/cognitive/effective-cognitive-policy';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import type { UUID } from '@/server/shared/types/uuid';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const agentId = '00000000-0000-0000-0000-000000000401' as UUID;

const buildRouter = (overrides: Partial<Record<string, { execute: (...args: any[]) => any }>>) =>
  new AgentRouter(
    createPinoLoggerMock() as any,
    (overrides.queryAgents ?? { execute: async () => [] }) as any,
    (overrides.queryAgentById ?? { execute: async () => null }) as any,
    (overrides.createAgent ?? { execute: async () => ({}) }) as any,
    (overrides.updateAgent ?? { execute: async () => null }) as any,
    (overrides.deleteAgent ?? { execute: async () => undefined }) as any,
  );

describe('AgentRouter', () => {
  it('rejects incompatible closed runtime saves before modifying the stored agent (S1OA-20)', async () => {
    for (const [code, message] of [
      ['operation_disabled', 'loop has no effective engine'],
      ['COGNITIVE_CAPABILITY_UNSUPPORTED', 'loop: decision_question_kind_unsupported:choice'],
      ['COGNITIVE_ENGINE_UNAVAILABLE', 'loop: decision_executor_unavailable'],
    ]) {
      const stored = {
        id: agentId,
        name: 'Unchanged',
        scopeProjectId: '00000000-0000-4000-8000-000000000403',
      };
      const before = structuredClone(stored);
      const policy = resolveEffectiveCognitivePolicy({
        agent: CognitivePolicySchema.parse({
          version: 1,
          controller: 'closed',
          routes:
            code === 'operation_disabled'
              ? {}
              : {
                  loop: {
                    engines: [
                      {
                        kind: 'decision',
                        id: '00000000-0000-4000-8000-000000000402',
                      },
                    ],
                  },
                },
        }),
      });
      const router = new AgentRouter(
        createPinoLoggerMock() as any,
        {} as any,
        { execute: async () => stored } as any,
        {} as any,
        {} as any,
        {
          execute: async (_id: unknown, data: unknown) => Object.assign(stored, data),
        } as any,
        {} as any,
        {} as any,
        {} as any,
        {
          inspect: async () => (code === 'operation_disabled' ? [] : [{ code, operation: 'loop', message }]),
        } as any,
        undefined,
        { resolveEffectivePolicy: async () => policy } as any,
      );
      await expect(router.updateAgent({ id: agentId, runtimeProfile: 'custom' } as any)).rejects.toThrow(`${code}: ${message}`);
      expect(stored).toEqual(before);
    }
  });
  it('delegates queryAgents to use-case', async () => {
    const agents = [
      {
        id: agentId,
        name: 'Agent',
        description: 'Test agent',
        systemPrompt: 'You are a test agent',
        toolUseMode: 'direct',
        skillUseMode: 'direct',
        mcpUseMode: 'direct',
      },
    ] as any[];
    const router = buildRouter({
      queryAgents: { execute: async () => agents },
    });

    const result = await router.queryAgents();
    expect(result).toEqual([
      expect.objectContaining({
        id: agentId,
        name: 'Agent',
        model: null,
      }),
    ]);
  });

  it('delegates queryAgentById to use-case', async () => {
    const router = buildRouter({
      queryAgentById: {
        execute: async (id: UUID) => ({
          id,
          name: 'Test',
          description: 'Test agent',
          systemPrompt: 'You are a test agent',
          toolUseMode: 'direct',
          skillUseMode: 'direct',
          mcpUseMode: 'direct',
        }),
      },
    });

    const result = await router.queryAgentById({ id: agentId });
    expect((result as any).id).toBe(agentId);
  });

  it('returns a redacted operation-oriented effective runtime contract', async () => {
    const policy = {
      controller: 'closed',
      routes: {
        loop: {
          engines: [{ kind: 'decision', id: '00000000-0000-4000-8000-000000000402' }],
          fallbackOn: ['low_confidence'],
          onUnsupported: 'error',
          timeoutMs: 5000,
          maxRetries: 1,
          minConfidence: 0.7,
        },
      },
      toolFilter: { allowed: ['jira.search'], denied: ['jira.write'] },
      memory: { retrieval: true },
      knowledge: { retrieval: true },
      provenance: { 'routes.loop': { source: 'agent' } },
      compatibilityDiagnostics: [],
      effectivePolicyHash: 'policy-hash',
    };
    const router = new AgentRouter(
      createPinoLoggerMock() as any,
      { execute: async () => [] } as any,
      {
        execute: async () => ({
          id: agentId,
          scopeProjectId: '00000000-0000-4000-8000-000000000403',
        }),
      } as any,
      { execute: async () => [] } as any,
      { execute: async () => ({}) } as any,
      { execute: async () => ({}) } as any,
      { execute: async () => ({}) } as any,
      { execute: async () => ({}) } as any,
      { execute: async () => [] } as any,
      {
        list: async () => [
          {
            ref: {
              kind: 'decision',
              id: '00000000-0000-4000-8000-000000000402',
            },
            name: 'Laya local',
            capabilities: ['selection', 'confidence'],
          },
        ],
        inspect: async () => [],
      } as any,
      undefined,
      {
        resolveEffectivePolicy: async () => policy,
        resolveEffectivePolicySummary: async () => ({
          controller: 'closed',
          memoryRetrieval: true,
          knowledgeRetrieval: true,
          toolFilter: policy.toolFilter,
          hasSubagentRoute: false,
          loopEngine: {
            kind: 'decision',
            ref: '00000000-0000-4000-8000-000000000402',
          },
          toolRoutingEngine: { kind: 'none', ref: null },
        }),
      } as any,
    );

    const result = await router.queryAgentEffectiveRuntime({
      agentId,
      projectId: '00000000-0000-4000-8000-000000000403',
    });
    const loop = result.operations.find((entry) => entry.operation === 'loop');
    expect(result.effectivePolicyHash).toBe('policy-hash');
    expect(result.capabilitySetHash).toBeNull();
    expect(result.capabilitySetHashStatus).toBe('runtime_snapshot_required');
    expect(loop?.engine).toEqual({
      kind: 'decision',
      ref: '00000000-0000-4000-8000-000000000402',
      name: 'Laya local',
      capabilities: ['selection', 'confidence'],
    });
    expect(loop?.questionKind).toBe('choice');
    expect(loop?.source).toBe('agent');
    expect(loop?.capabilityScope).toEqual({
      allowed: ['jira.search'],
      denied: ['jira.write'],
      dynamicCatalog: true,
    });
    expect(loop?.limits).toEqual({
      timeoutMs: 5000,
      maxRetries: 1,
      minConfidence: 0.7,
    });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('identifies the exact unavailable operation', async () => {
    const projectId = '00000000-0000-4000-8000-000000000403';
    const engineId = '00000000-0000-4000-8000-000000000402';
    const incompatibleEngineId = '00000000-0000-4000-8000-000000000404';
    const policy = {
      controller: 'closed',
      routes: {
        loop: {
          engines: [{ kind: 'decision', id: engineId }],
          fallbackOn: [],
          onUnsupported: 'error',
          timeoutMs: 5000,
          maxRetries: 0,
        },
        tool_selection: {
          engines: [{ kind: 'decision', id: incompatibleEngineId }],
          fallbackOn: [],
          onUnsupported: 'error',
          timeoutMs: 5000,
          maxRetries: 0,
        },
      },
      toolFilter: { allowed: [], denied: [] },
      memory: { retrieval: false },
      knowledge: { retrieval: false },
      provenance: { 'routes.loop': { source: 'project_default' } },
      compatibilityDiagnostics: [],
      effectivePolicyHash: 'same-hash',
    };
    const router = new AgentRouter(
      createPinoLoggerMock() as any,
      { execute: async () => [] } as any,
      {
        execute: async () => ({ id: agentId, scopeProjectId: projectId }),
      } as any,
      { execute: async () => [] } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {
        list: async () => [
          {
            ref: { kind: 'decision', id: engineId },
            name: 'Laya',
            capabilities: ['selection'],
            unavailableReason: 'offline',
          },
          {
            ref: { kind: 'decision', id: incompatibleEngineId },
            name: 'Limited decision model',
            capabilities: [],
          },
        ],
        inspect: async () => [
          {
            operation: 'loop',
            code: 'COGNITIVE_ENGINE_UNAVAILABLE',
            message: 'Laya is offline',
          },
          {
            operation: 'tool_selection',
            code: 'COGNITIVE_CAPABILITY_UNSUPPORTED',
            message: 'Laya cannot select tools',
          },
        ],
      } as any,
      undefined,
      {
        resolveEffectivePolicy: async () => policy,
        resolveEffectivePolicySummary: async () => ({
          controller: 'closed',
          memoryRetrieval: false,
          knowledgeRetrieval: false,
          toolFilter: policy.toolFilter,
          hasSubagentRoute: false,
          loopEngine: { kind: 'decision', ref: engineId },
          toolRoutingEngine: { kind: 'none', ref: null },
        }),
      } as any,
    );
    const result = await router.queryAgentEffectiveRuntime({
      agentId,
      projectId,
    });
    const loop = result.operations.find((entry) => entry.operation === 'loop');
    const toolSelection = result.operations.find((entry) => entry.operation === 'tool_selection');
    expect(loop?.status).toBe('unavailable');
    expect(loop?.diagnostics).toEqual([{ code: 'COGNITIVE_ENGINE_UNAVAILABLE', message: 'Laya is offline' }]);
    expect(toolSelection?.status).toBe('incompatible');
    expect(toolSelection?.diagnostics).toEqual([
      {
        code: 'COGNITIVE_CAPABILITY_UNSUPPORTED',
        message: 'Laya cannot select tools',
      },
    ]);
  });
});
