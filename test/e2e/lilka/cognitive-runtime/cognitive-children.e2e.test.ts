import { afterAll, beforeAll, expect, test } from 'bun:test';
import { AgentRepository } from '@/server/lilka/agents/domain/repositories/agent.repository';
import { CreateAgentUseCase } from '@/server/lilka/agents/domain/use-cases/create-agent.use-case';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';
import { createCognitivePreset } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-policy';
import { AdvisorExecutorContract } from '@/server/lilka/messages/domain/contracts/advisor-executor.contract';
import { SubagentExecutorContract } from '@/server/lilka/messages/domain/contracts/subagent-executor.contract';
import { UserSettingsContract } from '@/server/lilka/messages/domain/contracts/user-settings.contract';
import { buildClosedChildTools, CLOSED_DELEGATION_TOOL_NAME, createClosedChildBudget } from '@/server/lilka/messages/outbound/adapters/closed-child-tools';
import { CreateModelUseCase } from '@/server/lilka/models/domain/use-cases/create-model.use-case';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { bindCognitivePolicy, withCognitivePolicy } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
import type { CognitivePolicy } from '@/server/shared/types/cognitive-policy';
import type { UUID } from '@/server/shared/types/uuid';
import { createPersistedRuntimeHarness } from '../../../fixtures/cognitive-runtime/persisted-runtime-harness';

let harness: Awaited<ReturnType<typeof createPersistedRuntimeHarness>>;
beforeAll(async () => {
  harness = await createPersistedRuntimeHarness();
}, 30000);
afterAll(async () => {
  await harness?.close();
});

function quiet(policy: CognitivePolicy): CognitivePolicy {
  return { ...policy, memory: { ...policy.memory, retrieval: false, writeMode: 'disabled' }, knowledge: { ...policy.knowledge, retrieval: false } };
}
async function createAgent(name: string, policy: CognitivePolicy, modelId?: UUID) {
  const agent = await harness.app
    .get(CreateAgentUseCase)
    .execute({ name, systemPrompt: 'Complete the mission using the granted finite tools.', modelId, cognitivePolicy: quiet(policy) });
  return harness.app.get(QueryAgentByIdUseCase).execute(agent.id);
}
async function drain<T>(stream: AsyncGenerator<unknown, T>) {
  const events: any[] = [];
  let next = await stream.next();
  while (!next.done) {
    events.push(next.value);
    next = await stream.next();
  }
  return { result: next.value, events };
}
function generationPolicy(id: string) {
  return createCognitivePreset(ExecutionStrategy.SYSTEM_2_ONLY, { generationEngines: [{ kind: 'model', id }] });
}

test('CRU-22 persisted named child uses its own engine through real AiContract, SDK tool execution and provider transport', async () => {
  const ownModel = await harness.app
    .get(CreateModelUseCase)
    .execute({ providerId: harness.model.provider.id, name: 'child-own-model', supportsStreaming: true, supportsTools: true });
  const parent = await createAgent('Policy parent', generationPolicy(harness.model.id), harness.model.id);
  const child = await createAgent('Own policy child', generationPolicy(ownModel.id), ownModel.id);
  harness.stub.modelRequests.length = 0;
  const stream = harness.app.get(AdvisorExecutorContract).consultAdvisorStream({
    callerAgent: parent,
    advisorRef: { id: child.id },
    question: 'Record status.',
    depth: 1,
    userSettings: await harness.app.get(UserSettingsContract).getOrCreateDefault(),
  });
  const done = await drain(bindCognitivePolicy(parent.cognitivePolicy, stream));
  expect(done.result.text).toBe('Local model completed the task.');
  expect(done.events.some((event) => event.type === 'advisor-tool-call' && event.toolName === 'record_status')).toBe(true);
  expect(done.events.at(-1)).toMatchObject({ type: 'advisor-done' });
  expect(harness.stub.modelRequests).toHaveLength(2);
  expect(new Set(harness.stub.modelRequests.map((request) => request.model))).toEqual(new Set(['child-own-model']));
}, 20000);

test('CRU-22/23 multiple inherited children execute concurrently through the same runtime and return to their caller', async () => {
  const parent = await createAgent('Dynamic policy parent', generationPolicy(harness.model.id), harness.model.id);
  const userSettings = await harness.app.get(UserSettingsContract).getOrCreateDefault();
  harness.stub.modelRequests.length = 0;
  const results = await Promise.all(
    ['first', 'second'].map((mission) =>
      drain(
        bindCognitivePolicy(
          parent.cognitivePolicy,
          harness.app.get(SubagentExecutorContract).executeSubagentStream({
            parentAgent: parent,
            model: harness.model,
            prompt: `Record ${mission} status.`,
            systemPrompt: 'Use the finite status tool.',
            depth: 1,
            userSettings,
          }),
        ),
      ),
    ),
  );
  expect(results.map((done) => done.result.text)).toEqual(['Local model completed the task.', 'Local model completed the task.']);
  expect(results.every((done) => done.events.some((event) => event.type === 'subagent-tool-call' && event.toolName === 'record_status'))).toBe(true);
  expect(results.every((done) => done.events.at(-1)?.type === 'subagent-done')).toBe(true);
  expect(harness.stub.modelRequests).toHaveLength(4);
  expect(new Set(harness.stub.modelRequests.map((request) => request.model))).toEqual(new Set([harness.model.name]));
}, 20000);

test.each([
  'parallel',
  'sequential',
] as const)('CRU-09/22/23 a %s child plan completes distinct closed policies through SDK tool loops without generation', async (strategy) => {
  const decision = await harness.db.getRepository(DecisionModelEntity).findOneByOrFail({ externalModelId: 'jev-offline' });
  const policy = createCognitivePreset(ExecutionStrategy.SYSTEM_1_ONLY, {
    generationEngines: [],
    decisionEngine: { kind: 'decision', id: decision.id },
    decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed'] },
  });
  const parent = await createAgent(`Closed policy parent ${strategy}`, policy);
  const children: Awaited<ReturnType<typeof createAgent>>[] = [];
  for (const name of ['A', 'B']) {
    const ownEngine = await harness.db.getRepository(DecisionModelEntity).save({
      name: `Child ${strategy} ${name} decision`,
      backendKind: decision.backendKind,
      externalModelId: `child-${strategy}-${name}`,
      providerId: decision.providerId,
      supportsSpeculativeFanOut: true,
    });
    const ownPolicy = createCognitivePreset(ExecutionStrategy.SYSTEM_1_ONLY, {
      generationEngines: [],
      decisionEngine: { kind: 'decision', id: ownEngine.id },
      decisionPolicy: { enabledDomains: ['tool_routing', 'tool_args_closed'] },
    });
    children.push(await createAgent(`Closed policy child ${strategy} ${name}`, ownPolicy));
  }
  const bindings = Object.fromEntries(children.map((child, i) => [`ask_advisor_${i}`, { advisorAgentId: child.id, advisorName: child.name }]));
  const events: any[] = [];
  harness.stub.modelRequests.length = 0;
  harness.stub.requests.length = 0;
  const tools = await buildClosedChildTools({
    parentAgent: parent,
    goal: 'Record status.',
    depth: 0,
    budget: createClosedChildBudget(),
    advisorBindings: bindings,
    loadAdvisor: (id) => harness.app.get(AgentRepository).findAgentById(id as UUID),
    refreshAdvisorBindings: async () => bindings,
    advisorExecutor: harness.app.get(AdvisorExecutorContract),
    userSettings: await harness.app.get(UserSettingsContract).getOrCreateDefault(),
    onEvent: (event) => {
      events.push(event);
    },
  });
  const result = await withCognitivePolicy(parent.cognitivePolicy, () =>
    withoutSystem2(async () => {
      const execute = tools[CLOSED_DELEGATION_TOOL_NAME].execute;
      if (!execute) throw new Error('Missing finite plan executor');
      const output = await execute({ agentIds: children.map((child) => child.id), count: 2, strategy }, { toolCallId: 'plan', messages: [] });
      if (!output || typeof output !== 'object' || !(Symbol.asyncIterator in output)) throw new Error('Missing child progress stream');
      let final: unknown;
      for await (const item of output) final = item;
      return final;
    }),
  );
  expect(result).toMatchObject({ children: [{ agentId: children[0].id }, { agentId: children[1].id }] });
  expect(new Set(harness.stub.requests.map((request) => request.model))).toEqual(new Set([`child-${strategy}-A`, `child-${strategy}-B`]));
  expect(events.filter((event) => event.type === 'advisor-done')).toHaveLength(2);
  expect(events.filter((event) => event.type === 'advisor-tool-call' && event.toolName === 'record_status')).toHaveLength(2);
  expect(events.some((event) => event.type === 'advisor-error')).toBe(false);
  expect(harness.stub.requests.length).toBeGreaterThan(0);
  expect(harness.stub.modelRequests).toHaveLength(0);
}, 20000);
