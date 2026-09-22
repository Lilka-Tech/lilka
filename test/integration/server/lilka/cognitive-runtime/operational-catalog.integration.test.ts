import { expect, test } from 'bun:test';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { createProductionOperationalHarness } from '../../../../fixtures/cognitive-runtime/production-operational-harness';

test('S1OA-07 public live catalog includes all authorized capability kinds and removes denied entries', async () => {
  const h = await createProductionOperationalHarness({
    additionalTools: ['agent', 'memory', 'workflow'].map((kind) => ({
      name: `inspect_${kind}`,
      description: `Inspect authorized ${kind} state`,
      group: 'workspace',
      readOnly: true,
      parametersSchema: { type: 'object', 'x-capability-kind': kind, properties: {}, additionalProperties: false },
      execute: async () => ({ kind, state: 'ready' }),
    })),
  });
  try {
    const router = h.app.get(AgentRouter);
    const preview = await router.queryAgentEffectiveRuntime({ agentId: h.agent.id, projectId: h.projectId, userPrompt: 'inspect capabilities' });
    const materialization = preview.operations.find((item) => item.operation === 'loop')!.materialization as Array<{ capability: { kind: string } }>;
    expect(new Set(materialization.map((item) => item.capability.kind))).toEqual(
      new Set(['tool', 'mcp', 'filesystem', 'knowledge', 'memory', 'agent', 'workflow']),
    );
    expect(h.stub.requests).toEqual([]);
    await h.db
      .getRepository(AgentEntity)
      .update(h.agent.id, { cognitivePolicy: { ...h.policy, toolFilter: { denied: ['inspect_agent', 'inspect_memory', 'inspect_workflow'] } } });
    const denied = await router.queryAgentEffectiveRuntime({ agentId: h.agent.id, projectId: h.projectId, userPrompt: 'inspect capabilities' });
    const remaining = denied.operations.find((item) => item.operation === 'loop')!.materialization as Array<{ capability: { kind: string } }>;
    expect(new Set(remaining.map((item) => item.capability.kind))).toEqual(new Set(['tool', 'mcp', 'filesystem', 'knowledge']));
  } finally {
    await h.close();
  }
}, 120_000);
