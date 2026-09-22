import { expect, test } from 'bun:test';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { createProductionOperationalHarness } from '../../../../fixtures/cognitive-runtime/production-operational-harness';

test('S1OA-01/19 public catalog and non-loop inspection expose actual provider contracts', async () => {
  const h = await createProductionOperationalHarness();
  try {
    const router = h.app.get(AgentRouter);
    const catalog = await router.cognitiveEngines();
    expect(catalog.find((item) => item.ref.kind === 'decision' && item.ref.id === h.policy.routes.loop!.engines[0]!.id)?.decisionContract).toEqual({
      protocolVersion: 'systemone-v1',
      questionKinds: ['choice', 'score', 'noul'],
      maxBatchSize: 100,
      contextLimit: { status: 'unknown', tokens: null },
      confidence: { supported: true, semantics: 'provider_reported' },
      availability: 'available',
    });
    const policy = CognitivePolicySchema.parse({
      ...h.policy,
      routes: {
        ...h.policy.routes,
        tool_selection: h.policy.routes.loop,
        memory_selection: h.policy.routes.loop,
        knowledge_selection: h.policy.routes.loop,
        context_selection: h.policy.routes.loop,
        subagent_selection: h.policy.routes.loop,
        workflow_transition: h.policy.routes.loop,
      },
    });
    await h.db.getRepository(AgentEntity).update(h.agent.id, { cognitivePolicy: policy });
    const view = await router.queryAgentEffectiveRuntime({ agentId: h.agent.id, projectId: h.projectId, userPrompt: 'Inspect current capabilities' });
    for (const operation of ['tool_selection', 'memory_selection', 'knowledge_selection', 'context_selection', 'subagent_selection', 'workflow_transition']) {
      const item = view.operations.find((item) => item.operation === operation)!;
      expect(item.contract).toHaveProperty('wire.questions');
      expect(item.contract).toHaveProperty('normalization');
      expect(item.materialization).toBeArray();
    }
    expect(h.stub.requests).toEqual([]);
    const toolPreview = view.operations.find((item) => item.operation === 'tool_selection')!.contract as any;
    h.stub.options.choose = (id, question) => (id === 'routing_action' ? 'INVOKE_TOOL' : Object.keys(question.criteria)[0]);
    const agent = await h.db.getRepository(AgentEntity).findOneByOrFail({ id: h.agent.id });
    await h.app.get(DecisionOrchestratorService).runDomainCycle({ agent, domain: 'tool_routing', state: toolPreview.providerNeutral.state });
    expect(h.stub.requests.find((request) => Object.keys(request.questions).join() === 'tool_choice')).toEqual(toolPreview.wire);
    expect(JSON.stringify(view)).not.toContain('apiKey');
  } finally {
    await h.close();
  }
}, 120_000);
