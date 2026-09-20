import { expect, test } from 'bun:test';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AiContract } from '@/server/lilka/messages/domain/contracts/ai.contract';
import { CognitiveContextSelectionContract } from '@/server/lilka/messages/domain/contracts/cognitive-context-selection.contract';
import { KnowledgeContextContract } from '@/server/lilka/messages/domain/contracts/knowledge-context.contract';
import { MemoryContextContract } from '@/server/lilka/messages/domain/contracts/memory-context.contract';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { AdvisorExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/advisor-executor.adapter';
import { childRuntimeTextStream, prepareChildContext } from '@/server/lilka/messages/outbound/adapters/cognitive-child-stream';
import { SubagentExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/subagent-executor.adapter';
import { withCognitivePolicy, withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

const parentModelId = '00000000-0000-4000-8000-000000000011';
const childModelId = '00000000-0000-4000-8000-000000000012';
const decisionId = '00000000-0000-4000-8000-000000000013';
const settings = { defaultTimeout: 5000 } as any;
function policy(id = parentModelId) {
  return CognitivePolicySchema.parse({
    version: 1,
    controller: 'generative',
    memory: { retrieval: false },
    routes: { loop: { engines: [{ kind: 'model', id }] }, generation: { engines: [{ kind: 'model', id }] } },
  });
}
function agent(id: string, modelId = parentModelId): AgentEntity {
  const model = { id: modelId, name: modelId, provider: { name: 'openai' } };
  return {
    id,
    name: id,
    model,
    resolvedExecutionSequence: [{ type: 'model', id: modelId, entity: model }],
    resolvedCognitiveEngines: [{ type: 'model', id: modelId, entity: model }],
    cognitivePolicy: policy(modelId),
    toolUseMode: 'direct',
    skillUseMode: 'direct',
    mcpUseMode: 'direct',
    scopeProjectId: null,
  } as unknown as AgentEntity;
}
const parent = () => agent('00000000-0000-4000-8000-000000000001');
const child = () => agent('00000000-0000-4000-8000-000000000002', childModelId);
type Input = Parameters<AiContract['generateStream']>[0];
async function* textResult(text: string): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult> {
  yield { type: 'text-delta', text };
  return { text, streamParts: [], finishReason: 'stop' };
}
function fixture(run: AiContract['generateStream'] = () => textResult('child answer'), named = child(), coordinator?: SubagentDialogueCoordinator) {
  const captured: Input[] = [];
  let permissionsVersion = 0;
  const runtime = {
    generateStream: (input: Input) => {
      captured.push(input);
      return run(input);
    },
  };
  const memoryCalls: any[] = [];
  const knowledgeCalls: any[] = [];
  const moduleRef = {
    get: (token: unknown) => {
      if (token === AiContract) return runtime;
      if (token === MemoryContextContract)
        return {
          buildContext: async (input: any) => {
            memoryCalls.push(input);
            return input.agent.cognitivePolicy?.memory.retrieval
              ? {
                  projectMemory: {
                    scopeType: 'project',
                    scopeId: input.projectId,
                    entries: [{ id: 'own-memory', title: 'Own memory', content: `memory-for-${input.agent.id}` }],
                  },
                }
              : {};
          },
        };
      if (token === KnowledgeContextContract)
        return {
          prepareContext: async (input: any) => {
            knowledgeCalls.push(input);
            return { context: `knowledge-for-${input.agentId}`, citations: [] };
          },
        };
      if (token === CognitiveContextSelectionContract)
        return { select: async (input: any) => ({ memoryContext: input.memoryContext, knowledge: input.knowledge }) };
      throw new Error('Unexpected child runtime dependency');
    },
  };
  const ai = {
    getModelInstanceAsync: () => {
      throw new Error('Child bypassed cognitive runtime');
    },
  };
  const tools = { buildToolSet: async () => ({ [`granted_v${permissionsVersion++}`]: {} }) };
  const capabilities = { resolve: async () => ({ skills: [], toolPermissions: [] }) };
  const progressive = { queryToolInstructions: async () => '', querySkillInstructions: async () => '', queryMcpInstructions: async () => '' };
  const advisor = new AdvisorExecutorAdapter(
    createPinoLoggerMock() as never,
    ai as never,
    tools as never,
    progressive as never,
    capabilities as never,
    { findAgentById: async () => named } as never,
    {} as never,
    undefined,
    moduleRef as never,
  );
  const dynamic = new SubagentExecutorAdapter(
    createPinoLoggerMock() as never,
    ai as never,
    tools as never,
    progressive as never,
    capabilities as never,
    {} as never,
    advisor,
    undefined,
    coordinator,
    moduleRef as never,
  );
  return { captured, dynamic, advisor, memoryCalls, knowledgeCalls };
}
async function drain<T>(stream: AsyncGenerator<unknown, T>) {
  const events: any[] = [];
  let next = await stream.next();
  while (!next.done) {
    events.push(next.value);
    next = await stream.next();
  }
  return { events, result: next.value };
}
function params(owner = parent()) {
  return {
    parentAgent: owner,
    model: owner.model!,
    prompt: 'Perform the supplied mission',
    systemPrompt: 'Worker instructions',
    depth: 1,
    userSettings: settings,
    executionContext: { projectId: 'project', conversationId: 'conversation', generationRunId: 'run', traceId: 'trace' },
  };
}

test('CRU-22/23 dynamic child executes a frozen parent policy through the shared runtime and refreshes granted tools', async () => {
  const owner = parent();
  const f = fixture();
  const stream = f.dynamic.executeSubagentStream(params(owner));
  expect((await stream.next()).value).toMatchObject({ type: 'subagent-start', depth: 1 });
  owner.cognitivePolicy!.routes.loop!.engines[0].id = childModelId;
  const done = await drain(stream);
  expect(done.result.text).toBe('child answer');
  const input = f.captured[0];
  expect(input.agent.cognitivePolicy!.routes.loop!.engines[0].id).toBe(parentModelId);
  expect(input.agent.systemPrompt).toBe('Worker instructions');
  expect(input.childExecution).toMatchObject({ depth: 1, maxDepth: 3, maxToolSteps: 8, policySource: 'inherit_snapshot', delegation: 'caller' });
  expect(input.traceId).toBe('trace');
  const first = await input.childExecution!.buildTools();
  const second = await input.childExecution!.buildTools();
  expect(Object.keys(first)).not.toEqual(Object.keys(second));
});

test('CRU-22/23 named child uses its own different model/policy, and a legacy named child retains its own config', async () => {
  for (const legacy of [false, true]) {
    const named = child();
    if (legacy) named.cognitivePolicy = null;
    const f = fixture(undefined, named);
    const done = await drain(
      f.advisor.consultAdvisorStream({
        callerAgent: parent(),
        advisorRef: { id: named.id },
        question: 'Check the supplied fact',
        depth: 1,
        userSettings: settings,
      }),
    );
    expect(done.result.text).toBe('child answer');
    expect(f.captured[0].model.id).toBe(childModelId);
    expect(f.captured[0].agent.cognitivePolicy).toEqual(named.cognitivePolicy);
    expect(f.captured[0].childExecution?.policySource).toBe('own');
  }
});

test('CRU-05/22/27 ancestor denial prevents a named child from selecting a forbidden engine', async () => {
  const owner = parent();
  owner.cognitivePolicy!.deniedEngines = [{ kind: 'model', id: childModelId }];
  const f = fixture();
  await expect(
    drain(f.advisor.consultAdvisorStream({ callerAgent: owner, advisorRef: { id: child().id }, question: 'Question', depth: 1, userSettings: settings })),
  ).rejects.toThrow('ancestor_engine_denied');
  expect(f.captured).toEqual([]);
});

test('CRU-09/22 closed parent can run a closed child with no generative model and rejects an open child', async () => {
  const closedPolicy = CognitivePolicySchema.parse({
    version: 1,
    controller: 'closed',
    memory: { retrieval: false },
    routes: { loop: { engines: [{ kind: 'decision', id: decisionId }] } },
  });
  const owner = parent();
  owner.cognitivePolicy = closedPolicy;
  const named = child();
  named.cognitivePolicy = closedPolicy;
  named.model = null;
  named.resolvedExecutionSequence = [];
  const f = fixture(undefined, named);
  expect(
    (
      await drain(
        f.advisor.consultAdvisorStream({
          callerAgent: owner,
          advisorRef: { id: named.id },
          question: 'Exact finite mission',
          depth: 1,
          userSettings: settings,
        }),
      )
    ).result.text,
  ).toBe('child answer');
  expect(f.captured[0].model.provider).toBeUndefined();
  const open = fixture();
  await expect(
    drain(
      open.advisor.consultAdvisorStream({
        callerAgent: owner,
        advisorRef: { id: child().id },
        question: 'Generate new instructions',
        depth: 1,
        userSettings: settings,
      }),
    ),
  ).rejects.toThrow('SYSTEM_1_ONLY_UNSUPPORTED');
  expect(open.captured).toEqual([]);
});

test('CRU-22/23 existing team coordinator runs two policy children concurrently and returns results without duplicate dispatch', async () => {
  let workersStarted = 0;
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const f = fixture(
    async function* (input) {
      if (input.childExecution?.role === 'team-leader') {
        for (const name of ['first', 'second'])
          yield { type: 'tool-call', toolName: 'spawn_subagent', toolCallId: name, input: { prompt: name, systemPrompt: `Worker ${name}` } };
        yield { type: 'text-delta', text: 'Team completed' };
        return { text: 'Team completed', streamParts: [], finishReason: 'stop' };
      }
      workersStarted++;
      if (workersStarted === 2) release();
      await barrier;
      return yield* textResult(`Result ${input.parsedPrompt[0].type === 'text' ? input.parsedPrompt[0].text : ''}`);
    },
    child(),
    new SubagentDialogueCoordinator(),
  );
  const owner = parent();
  const done = await drain(
    f.dynamic.executeTeamStream({
      ...params(owner),
      objective: 'Complete both tasks',
      suggestedTasks: ['first', 'second'],
      leaderSystemPrompt: 'Coordinate the team',
    }),
  );
  expect(workersStarted).toBe(2);
  expect(done.result.text).toBe('Team completed');
  expect(
    done.events
      .filter((event) => event.type === 'subagent-done' && event.depth === 2)
      .map((event) => event.result)
      .sort(),
  ).toEqual(['Result first', 'Result second']);
  expect(f.captured).toHaveLength(3);
}, 10_000);

test('CRU-13 child stream closure cancels the shared generator and preserves provider errors', async () => {
  let released = false;
  async function* source(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult> {
    try {
      yield { type: 'text-delta', text: 'started' };
      return { text: 'done', streamParts: [] };
    } finally {
      released = true;
    }
  }
  const stream = childRuntimeTextStream(source());
  await stream.next();
  await stream.return();
  expect(released).toBe(true);
  async function* failed(): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult> {
    yield { type: 'error', error: new Error('engine unavailable') };
    return { text: '', streamParts: [] };
  }
  await expect(drain(childRuntimeTextStream(failed()))).rejects.toThrow('engine unavailable');
});

test('CRU-22/23 policy children retain the existing maximum depth guard before any runtime invocation', async () => {
  const f = fixture();
  const done = await drain(f.dynamic.executeSubagentStream({ ...params(), depth: 3 }));
  expect(done.events[0]).toMatchObject({ type: 'subagent-error' });
  expect(f.captured).toEqual([]);
});

test('CRU-22/23 shared child resumes with the parent answer in context after ask_parent', async () => {
  const coordinator = new SubagentDialogueCoordinator();
  let turns = 0;
  const f = fixture(
    async function* () {
      if (turns++ === 0) {
        yield { type: 'tool-call', toolName: 'ask_parent', input: { question: 'Which color?' } };
        return { text: '', streamParts: [], finishReason: 'tool-calls' };
      }
      return yield* textResult('The answer is blue');
    },
    child(),
    coordinator,
  );
  const answer = coordinator.waitForNext('run' as never).then((pending) => {
    if (!pending) throw new Error('Question missing');
    coordinator.submitAnswer(pending.questionId, 'blue');
  });
  const done = await drain(f.dynamic.executeSubagentStream(params()));
  await answer;
  expect(done.result.text).toBe('The answer is blue');
  expect(f.captured).toHaveLength(2);
  expect(f.captured[1].history[0].content).toBe('Perform the supplied mission');
  expect(f.captured[1].parsedPrompt).toEqual([{ type: 'text', text: expect.stringContaining('blue') }]);
  expect(done.events.some((event) => event.type === 'subagent-question')).toBe(true);
  expect(done.events.some((event) => event.type === 'subagent-answer' && event.answer === 'blue')).toBe(true);
}, 10_000);

test('CRU-17/19/22 named child builds its own memory and Knowledge context instead of inheriting parent content', async () => {
  const named = child();
  named.cognitivePolicy!.memory.retrieval = true;
  named.cognitivePolicy!.memory.scopes = ['project' as never];
  const f = fixture(undefined, named);
  await drain(
    f.advisor.consultAdvisorStream({
      callerAgent: parent(),
      advisorRef: { id: named.id },
      question: 'Child mission',
      depth: 1,
      userSettings: settings,
      executionContext: { projectId: 'project', traceId: 'trace', userProfileId: 'resolved-user' },
    }),
  );
  expect(f.memoryCalls[0]).toMatchObject({
    agent: { id: named.id },
    query: 'Child mission',
    projectId: 'project',
    userProfileId: 'resolved-user',
    traceId: 'trace',
  });
  expect(f.captured[0].memoryContext?.projectMemory?.entries[0].content).toBe(`memory-for-${named.id}`);
  expect(f.captured[0].knowledgeContext).toBe(`knowledge-for-${named.id}`);
  expect(f.knowledgeCalls[0].agentId).toBe(named.id);
});

test('CRU-17/22 private child memory requires the resolved user principal and never substitutes an Agent identity', async () => {
  const named = child();
  named.cognitivePolicy!.memory.retrieval = true;
  const f = fixture(undefined, named);
  await expect(
    drain(f.advisor.consultAdvisorStream({ callerAgent: parent(), advisorRef: { id: named.id }, question: 'Child mission', depth: 1, userSettings: settings })),
  ).rejects.toThrow('memory_principal_unavailable');
  expect(f.memoryCalls).toEqual([]);
  expect(f.captured).toEqual([]);
});

test('CRU-13/22 child reports a recoverable tool failure and retains a later successful runtime answer', async () => {
  const f = fixture(async function* () {
    yield { type: 'tool-error', toolCallId: 'failed-tool', toolName: 'available_tool', error: new Error('temporary tool failure') };
    return yield* textResult('Recovered result');
  });
  const done = await drain(f.dynamic.executeSubagentStream(params()));
  expect(done.result.text).toBe('Recovered result');
  expect(done.events.some((event) => event.type === 'subagent-error' && event.error === 'temporary tool failure')).toBe(true);
});

test('CRU-22/27 child context selection executes its own route while preserving ancestor engine denial', async () => {
  const owner = parent();
  const named = child();
  const engine = { kind: 'decision' as const, id: decisionId };
  named.cognitivePolicy = CognitivePolicySchema.parse({
    ...named.cognitivePolicy,
    routes: { ...named.cognitivePolicy!.routes, memory_selection: { engines: [engine] } },
  });
  const moduleRef = {
    get: (token: unknown) => {
      if (token === MemoryContextContract)
        return { buildContext: () => withConfiguredInvocation(engine, 'memory_selection', async () => ({ selectedByChild: true })) };
      if (token === KnowledgeContextContract) return { prepareContext: async () => ({ context: '', citations: [] }) };
      if (token === CognitiveContextSelectionContract) return { select: async (input: unknown) => input };
      throw new Error('Unexpected dependency');
    },
  };
  const run = () => prepareChildContext(moduleRef as never, named, 'Child question');
  expect(await withCognitivePolicy(owner.cognitivePolicy, run)).toMatchObject({ memoryContext: { selectedByChild: true } });
  owner.cognitivePolicy!.deniedEngines = [engine];
  await expect(withCognitivePolicy(owner.cognitivePolicy, run)).rejects.toThrow('engine_denied');
});
