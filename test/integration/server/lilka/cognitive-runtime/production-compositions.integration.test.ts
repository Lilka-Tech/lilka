import { expect, test } from 'bun:test';
import { jsonSchema } from 'ai';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { UpdateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/update-agent.use-case';
import { AgentRouter } from '@/server/lilka/agents/inbound/routers/agent.router';
import { AgentCompositionSeedService } from '@/server/lilka/agents/outbound/seed/agent-composition-seed.service';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { ToolSetBuilderContract } from '@/server/lilka/messages/domain/contracts/tool-set-builder.contract';
import { MessageEntity } from '@/server/lilka/messages/domain/entities/message.entity';
import { ConversationGenerationRunService } from '@/server/lilka/messages/domain/services/conversation-generation-run.service';
import { MessageRouter } from '@/server/lilka/messages/inbound/routers/message.router';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { createPersistedRuntimeHarness } from '../../../../fixtures/cognitive-runtime/persisted-runtime-harness';

test('S1OA-18/19 unmodified persisted seeds inspect each decision helper, exact materialization and live argument coverage independently of controller', async () => {
  const h = await createPersistedRuntimeHarness();
  try {
    const installed = await h.app.get(AgentCompositionSeedService).install({
      projectId: h.projectId,
      decisionEngine: { kind: 'decision', id: h.decision.id },
      generativeEngine: { kind: 'model', id: h.model.id },
    });
    const router = h.app.get(AgentRouter);
    const builder = h.app.get(ToolSetBuilderContract);
    const build = builder.buildToolSet.bind(builder);
    let inspectionEffects = 0;
    builder.buildToolSet = async (...args) => {
      const tools = await build(...args);
      return {
        record_status: {
          ...tools.record_status!,
          execute: async (...effectArgs: Parameters<NonNullable<typeof tools.record_status.execute>>) => {
            inspectionEffects++;
            return tools.record_status!.execute!(...effectArgs);
          },
          inputSchema: jsonSchema({
            type: 'object',
            properties: { enabled: { type: 'boolean', const: true }, count: { type: 'integer', const: 2 } },
            required: ['enabled', 'count'],
            additionalProperties: false,
          }),
        },
      };
    };
    h.stub.options.completeDistribution = true;
    h.stub.options.choose = (id, question) =>
      id === 'routing_action' ? 'INVOKE_TOOL' : id === 'tool_choice' ? 'tool:record_status' : Object.keys(question.criteria)[0];
    for (const [key, agent] of Object.entries(installed.agents)) {
      await inspectSeedAgent(h, router, key, agent, inspectionEffects);
    }
  } finally {
    await h.close();
  }
}, 30000);

async function inspectSeedAgent(h: any, router: AgentRouter, key: string, agent: any, inspectionEffects: number): Promise<void> {
  h.stub.requests.length = 0;
  h.stub.modelRequests.length = 0;
  const view = await router.queryAgentEffectiveRuntime({
    agentId: agent.id,
    projectId: h.projectId,
    userPrompt: 'Record the project status.',
    selectedToolName: 'record_status',
  });
  expect(h.stub.requests).toEqual([]);
  expect(h.stub.modelRequests).toEqual([]);
  expect(inspectionEffects).toBe(0);
  expect(view.capabilitySetHashStatus).toBe('available');
  for (const operation of view.operations) assertInspectedOperation(key, operation);
  if (key === 'system2Only') return;
  const selected = view.operations.find((item) => item.operation === 'tool_selection')!;
  const argumentContract = view.operations.find((item) => item.operation === 'tool_arguments')!;
  const advisorToolName = key === 'system1First' ? 'ask_advisor_system_2_only' : 'ask_advisor_system_1_only';
  assertMaterialization(key, advisorToolName, selected, argumentContract);
  const persisted = await h.db.getRepository(AgentEntity).findOneByOrFail({ id: agent.id });
  expect(persisted.cognitivePolicy).toEqual(agent.cognitivePolicy);
  await assertDecisionContracts(h, key, advisorToolName, persisted, selected, argumentContract);
}

function assertMaterialization(key: string, advisorToolName: string, selected: any, argumentContract: any): void {
  const expectedAdvisor = key.endsWith('First') ? [advisorMaterialization(key, advisorToolName)] : [];
  expect((selected.materialization as any[]).filter((item) => item.questionId === 'tool_choice')).toEqual([
    {
      questionId: 'tool_choice',
      candidateId: 'tool:record_status',
      kind: 'tool',
      target: {
        toolName: 'record_status',
        description: 'Persist a status record in the isolated test workspace',
        ...(key.startsWith('system1') ? { openArgumentNames: [] } : {}),
      },
    },
    ...expectedAdvisor,
  ]);
  expect((argumentContract.materialization as any[]).filter((item) => item.kind === 'arg_value')).toEqual([
    { questionId: 'arg:enabled', candidateId: 'value:true', kind: 'arg_value', target: { value: true } },
    { questionId: 'arg:count', candidateId: 'value:2', kind: 'arg_value', target: { value: 2 } },
  ]);
}

function advisorMaterialization(key: string, advisorToolName: string) {
  return {
    questionId: 'tool_choice',
    candidateId: `tool:${advisorToolName}`,
    kind: 'tool',
    target: {
      toolName: advisorToolName,
      description:
        key === 'system1First'
          ? 'Delegate the exact current request to System 2 only. Produce a bounded draft only when this task needs new text. Preserve supplied evidence and uncertainty, then return control to the principal.'
          : 'Delegate the exact current request to System 1 only. Evaluate a bounded decision using only the supplied evidence and authorized candidates. Return structured findings and uncertainty, then return control to the principal.',
      ...(key === 'system1First' ? { openArgumentNames: ['question'] } : {}),
    },
  };
}

async function assertDecisionContracts(h: any, key: string, advisorToolName: string, persisted: any, selected: any, argumentContract: any): Promise<void> {
  const orchestrator = h.app.get(DecisionOrchestratorService);
  const selectionContract = selected.contract as any;
  expect(selectionContract.normalization.find((item: any) => item.questionId === 'tool_choice')).toEqual({
    questionId: 'tool_choice',
    kind: 'choice',
    confidence: 'provider_reported_0_to_1',
    selectedId: 'answers[questionId].choice',
    probabilities: 'answers[questionId].probabilities mapped from wire aliases to candidate IDs',
    candidates: ['tool:record_status', ...(key.endsWith('First') ? [`tool:${advisorToolName}`] : [])],
    aliases: {},
  });
  await orchestrator.runDomainCycle({ agent: persisted, domain: 'tool_routing', state: selectionContract.providerNeutral.state });
  expect(h.stub.requests.find((request: any) => 'tool_choice' in request.questions)).toEqual(selectionContract.wire);
  h.stub.requests.length = 0;
  const argsContract = argumentContract.contract as any;
  expect(argsContract.normalization).toEqual(
    ['enabled', 'count'].map((name) => ({
      questionId: `arg:${name}`,
      kind: 'choice',
      confidence: 'provider_reported_0_to_1',
      selectedId: 'answers[questionId].choice',
      probabilities: 'answers[questionId].probabilities mapped from wire aliases to candidate IDs',
      candidates: [`value:${name === 'enabled' ? 'true' : '2'}`, key.startsWith('system1') ? 'UNSUPPORTED' : 'SYSTEM_2'],
      aliases: {},
    })),
  );
  await orchestrator.runDomainCycle({
    agent: persisted,
    domain: 'tool_args_closed',
    state: argsContract.providerNeutral.state,
    context: { selectedToolName: 'record_status' },
  });
  expect(h.stub.requests.find((request: any) => 'arg:enabled' in request.questions)).toEqual(argsContract.wire);
}

function assertInspectedOperation(key: string, operation: any): void {
  if (operation.engine?.kind !== 'decision') {
    expect(operation.contractStatus).toBe('not_applicable');
    expect(operation.contract).toBeUndefined();
    if (operation.engine) expect(operation.contractReason).toBe('generative_operation_has_no_system1_contract');
    return;
  }
  expect({ key, operation: operation.operation, status: operation.contractStatus }).toEqual({ key, operation: operation.operation, status: 'available' });
  expect(operation.contract).toHaveProperty('providerNeutral.space.questions');
  expect(operation.contract).toHaveProperty('wire.questions');
  expect(operation.contract).toHaveProperty('normalization');
  expect(operation.argumentCoverage.sources).toEqual(key.endsWith('First') ? ['message_slot', 'constant'] : ['constant']);
  const covered = operation.argumentCoverage.capabilities as any[];
  expect(covered).toHaveLength(key.endsWith('First') ? 2 : 1);
  const runtimeCapability = covered.find((item) => item.capability.id === 'runtime:record_status');
  expect(runtimeCapability.requiredFields).toEqual([
    { name: 'enabled', status: 'resolved', source: 'constant' },
    { name: 'count', status: 'resolved', source: 'constant' },
  ]);
  expect(runtimeCapability.requiredInput).toEqual([]);
  expect(runtimeCapability.arguments.enabled.value).toBe(true);
  expect(runtimeCapability.arguments.count.value).toBe(2);
  if (key.endsWith('First')) assertAdvisorCoverage(covered);
}

function assertAdvisorCoverage(covered: any[]): void {
  const advisorCapability = covered.find((item) => item.capability.kind === 'agent');
  expect(advisorCapability.capability.id).toStartWith('advisor:');
  expect(advisorCapability.requiredFields).toEqual([{ name: 'question', status: 'resolved', source: 'message_slot' }]);
  expect(advisorCapability.requiredInput).toEqual([]);
  expect(advisorCapability.arguments.question.value).toBe('Record the project status.');
}

test('four persisted composition seeds execute through the public conversation route with their declared controllers', async () => {
  const h = await createPersistedRuntimeHarness();
  const calls: string[] = [];
  h.stub.options.onRequest = () => {
    calls.push('decision');
  };
  h.stub.options.onModelRequest = () => {
    calls.push('model');
  };
  try {
    const installed = await h.app
      .get(AgentCompositionSeedService)
      .install({ projectId: h.projectId!, decisionEngine: { kind: 'decision', id: h.decision.id }, generativeEngine: { kind: 'model', id: h.model.id } });
    const builder = h.app.get(ToolSetBuilderContract);
    const build = builder.buildToolSet.bind(builder);
    const effects: unknown[] = [];
    h.stub.options.completeDistribution = true;
    h.stub.options.probabilityTrue = () => (effects.length ? 1 : 0);
    builder.buildToolSet = async (...args) => {
      const tools = await build(...args);
      const original = tools.record_status!;
      return {
        record_status: {
          ...original,
          inputSchema: jsonSchema({
            type: 'object',
            properties: { enabled: { type: 'boolean', const: true }, count: { type: 'integer', const: 2 } },
            required: ['enabled', 'count'],
            additionalProperties: false,
          }),
          execute: async (value: Record<string, unknown>, signal: AbortSignal) => {
            effects.push(value);
            return original.execute!(value, signal);
          },
        },
      } as any;
    };
    h.stub.options.choose = (id, question) => {
      if (id === 'next_action') return Object.keys(question.criteria).find((key) => key.startsWith('proposal:')) ?? 'DONE';
      if (id === 'routing_action') return 'INVOKE_TOOL';
      if (id === 'tool_choice') return 'tool:record_status';
      return Object.keys(question.criteria)[0];
    };
    const router = h.app.get(MessageRouter);
    const service = h.app.get(ConversationGenerationRunService);
    for (const [key, agent] of Object.entries(installed.agents)) {
      await runCompositionCase(h, key, agent, router, service, effects, calls);
    }
  } finally {
    await h.close();
  }
}, 30000);

async function runCompositionCase(
  h: any,
  key: string,
  agent: any,
  router: MessageRouter,
  service: ConversationGenerationRunService,
  effects: unknown[],
  calls: string[],
) {
  if (key === 'system2First') await configureFallback(h, agent);
  const preview = await h.app.get(AgentRouter).queryAgentEffectiveRuntime({ agentId: agent.id, projectId: h.projectId });
  h.stub.requests.length = 0;
  h.stub.modelRequests.length = 0;
  effects.length = 0;
  calls.length = 0;
  h.stub.options.failFirstModelRequest = key === 'system2First';
  h.stub.options.failFirstDecisionRequest = key === 'system1First';
  const started = await router.startConversationGeneration({ agentId: agent.id, projectId: h.projectId, userPrompt: 'Record the project status.' } as any);
  const run = await waitForRun(service, started.runId);
  const messages = await h.db.getRepository(MessageEntity).findBy({ conversationId: started.conversationId });
  assertCompositionCase(h, key, run, preview, JSON.stringify(messages), effects, calls);
}

async function configureFallback(h: any, agent: any): Promise<void> {
  const alternative = await h.app
    .get(CreateModelUseCase)
    .execute({ providerId: h.model.provider!.id, name: 'configured-fallback', supportsTools: true, supportsStreaming: true });
  await h.app.get(UpdateAgentUseCase).execute(agent.id, {
    cognitivePolicy: {
      ...agent.cognitivePolicy,
      routes: {
        ...agent.cognitivePolicy.routes,
        loop: {
          ...agent.cognitivePolicy.routes.loop,
          engines: [...agent.cognitivePolicy.routes.loop.engines, { kind: 'model', id: alternative.id }],
          fallbackOn: ['error'],
        },
      },
    },
  });
}

async function waitForRun(service: ConversationGenerationRunService, runId: string) {
  let run = await service.queryRunById(runId as any);
  for (let i = 0; run && ['pending', 'running'].includes(run.status) && i < 300; i++) {
    await Bun.sleep(10);
    run = await service.queryRunById(runId as any);
  }
  return run;
}

function assertCompositionCase(h: any, key: string, run: any, preview: any, output: string, effects: unknown[], calls: string[]): void {
  expect({ key, status: run?.status, error: run?.error }).toEqual({ key, status: 'completed', error: undefined });
  expect(run?.executorKind).toBe(key.startsWith('system1') ? 'closed' : 'generative');
  expect(run?.effectivePolicyHash).toBe(preview.effectivePolicyHash);
  expect(output).toContain(key.startsWith('system1') ? 'fixture-effect-recorded' : 'Local model completed the task.');
  expect(effects).toEqual([{ enabled: true, count: 2 }]);
  assertControllerTrace(h, key, run, output, calls);
}

function assertControllerTrace(h: any, key: string, run: any, output: string, calls: string[]): void {
  if (key === 'system1Only') {
    expect(h.stub.modelRequests).toEqual([]);
    expect(calls).toEqual(['decision', 'decision']);
  } else if (key === 'system1First') {
    expect(calls).toEqual(['decision', 'model', 'decision', 'decision', 'decision', 'decision', 'model', 'decision']);
    expect(h.stub.modelRequests.map((request: any) => request.model)).toEqual([h.model.name, h.model.name]);
    expect(output).toContain('Local model completed the task.');
    expect(run?.closedTrace?.filter((entry: any) => entry.kind === 'generation').map((entry: any) => entry.outcome)).toEqual(['requested', 'completed']);
  } else if (key === 'system2Only') {
    expect(h.stub.requests).toEqual([]);
    expect(calls).toEqual(['model', 'model']);
  } else {
    expect(calls).toEqual(['decision', 'decision', 'model', 'decision', 'decision', 'model', 'model']);
    expect(h.stub.modelRequests.map((request: any) => request.model)).toEqual([h.model.name, 'configured-fallback', 'configured-fallback']);
  }
}
