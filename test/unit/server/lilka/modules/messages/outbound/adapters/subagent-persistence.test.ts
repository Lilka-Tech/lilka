// biome-ignore-all lint/suspicious/noExplicitAny: boundary fixtures intentionally replace private runtime and persistence seams.
// biome-ignore-all lint/correctness/useYield: terminal-only async generator fixtures exercise finish and cancellation paths.
import { expect, it } from 'bun:test';
import { SubagentDialogueCoordinator } from '@/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service';
import { SubagentExecutorAdapter } from '@/server/lilka/messages/outbound/adapters/subagent-executor.adapter';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

function fixture() {
  const begun: any[] = [];
  const finished: any[] = [];
  const persistence = {
    async beginInline(input: any) {
      const conversationId = `child-${begun.length + 1}`;
      const handle = {
        conversationId,
        agent: { ...input.parentAgent, id: `agent-${conversationId}`, systemPrompt: input.systemPrompt },
        generationRunId: `run-${conversationId}`,
        userMessageId: `user-${conversationId}`,
        accountUserId: 'principal',
        conversationMessage: {
          sourceConversationId: input.parentConversationId,
          sourceConversationTitle: input.parentConversationId,
          targetConversationId: conversationId,
          targetConversationTitle: conversationId,
          message: input.prompt,
        },
      };
      begun.push({ input, handle });
      return handle;
    },
    async finishInline(handle: any, result: any, error: unknown) {
      finished.push({ handle, result, error });
      return { ...result, subagentId: handle.conversationId, conversationId: handle.conversationId, conversationMessage: handle.conversationMessage };
    },
  };
  const adapter = new SubagentExecutorAdapter(createPinoLoggerMock() as any, {} as any, {} as any, {} as any, new SubagentDialogueCoordinator(), {
    get: () => persistence,
  } as any);
  const params = {
    parentAgent: { id: 'root-agent', deniedEngines: [] } as any,
    model: { id: 'model', provider: { name: 'openai' } } as any,
    prompt: 'Bounded task',
    systemPrompt: 'Worker role',
    depth: 1,
    userSettings: {} as any,
    executionContext: { conversationId: 'root-conversation', projectId: 'project', generationRunId: 'root-run', userProfileId: 'principal', maxDepth: 3 },
  };
  return { adapter, params, begun, finished };
}
async function drain(stream: AsyncGenerator<any, any>) {
  const events: any[] = [];
  let next = await stream.next();
  while (!next.done) {
    events.push(next.value);
    next = await stream.next();
  }
  return { events, result: next.value };
}

it('persists inline spawn and switches the runtime to the child agent/conversation/run without widening ancestry', async () => {
  const { adapter, params, begun, finished } = fixture();
  let runtime: any;
  (adapter as any).runSubagentTurns = async function* (input: any) {
    runtime = input;
    return { text: 'Finished' };
  };
  const { events, result } = await drain(adapter.executeSubagentStream(params));
  expect(begun[0].input.parentConversationId).toBe('root-conversation');
  expect(runtime.parentAgent.id).toBe('agent-child-1');
  expect(runtime.executionContext).toMatchObject({
    conversationId: 'child-1',
    generationRunId: 'run-child-1',
    userProfileId: 'principal',
    parentAgentId: 'root-agent',
    maxDepth: 3,
  });
  expect(events.map((event) => event.subagentId)).toEqual(['child-1', 'child-1']);
  expect(result).toMatchObject({ subagentId: 'child-1', conversationId: 'child-1', text: 'Finished' });
  expect(finished).toHaveLength(1);
  expect(finished[0].error).toBeUndefined();
});

it('finalizes failures and consumer cancellation once, without emitting successful completion', async () => {
  for (const scenario of ['throw', 'returned-error', 'cancel'] as const) {
    const { adapter, params, finished } = fixture();
    (adapter as any).runSubagentTurns = async function* () {
      if (scenario === 'throw') throw new Error('provider failed');
      return { text: 'Failure', error: 'provider failed' };
    };
    const stream = adapter.executeSubagentStream(params);
    expect((await stream.next()).value.type).toBe('subagent-start');
    if (scenario === 'cancel') await stream.return({ text: '' });
    else {
      const { events, result } = await drain(stream);
      expect(result.error).toBe('provider failed');
      expect(events.some((event) => event.type === 'subagent-done')).toBe(false);
    }
    expect(finished).toHaveLength(1);
    expect(finished[0].error).toBeInstanceOf(Error);
    expect(Boolean(finished[0].result.cancelled)).toBe(scenario === 'cancel');
  }
});

it('keeps task-only workers ephemeral and refuses silent persistence fallback in conversation context', async () => {
  const { params } = fixture();
  const adapter = new SubagentExecutorAdapter(createPinoLoggerMock() as any, {} as any, {} as any, {} as any);
  (adapter as any).runSubagentTurns = async function* () {
    return { text: 'Task result' };
  };
  await expect(drain(adapter.executeSubagentStream(params))).rejects.toThrow('PERSISTED_SUBAGENT_SERVICE_UNAVAILABLE');
  const { result } = await drain(adapter.executeSubagentStream({ ...params, executionContext: { projectId: 'project' } }));
  expect(result.text).toBe('Task result');
  expect(result.conversationId).toBeUndefined();
});

it('persists team leader under root and concurrent workers under leader, returning durable member receipts', async () => {
  const { adapter, params, begun, finished } = fixture();
  (adapter as any).startStream = async (_model: any, _system: string, _prompt: string, _agent: any, _settings: any, _depth: number, role: string) => ({
    fullStream: (async function* () {
      if (role === 'team-leader') {
        yield { type: 'tool-call', toolCallId: 'spawn-a', toolName: 'spawn_subagent', input: { prompt: 'Task A', systemPrompt: 'Worker A' } };
        yield { type: 'tool-call', toolCallId: 'spawn-b', toolName: 'spawn_subagent', input: { prompt: 'Task B', systemPrompt: 'Worker B' } };
      }
      yield {
        type: 'tool-call',
        toolCallId: 'submit',
        toolName: 'submit_result',
        input: { result: role === 'team-leader' ? 'Team complete' : 'Worker complete' },
      };
    })(),
  });
  const { result } = await drain(
    adapter.executeTeamStream({ ...params, depth: 0, objective: 'Team objective', suggestedTasks: ['Task A', 'Task B'], leaderSystemPrompt: 'Coordinate' }),
  );
  expect(begun.map((item) => item.input.parentConversationId)).toEqual(['root-conversation', 'child-1', 'child-1']);
  expect(result.subagentId).toBe('child-1');
  expect(result.results.map((item: any) => item.subagentId)).toEqual(['child-2', 'child-3']);
  expect(result.results.every((item: any) => item.conversationMessage.sourceConversationId === 'child-1')).toBe(true);
  expect(finished).toHaveLength(3);
});

it('routes persisted workers ask_parent to the leader dialogue run while retaining each child generation run', async () => {
  const { adapter, params, begun } = fixture();
  (adapter as any).startStream = async (...args: any[]) => {
    const role = args[6];
    const context = args[10];
    const prior = args[11];
    return {
      fullStream: (async function* () {
        if (role === 'team-leader' && prior?.length) {
          yield { type: 'text-delta', text: 'Use the existing contract.' };
        } else if (role === 'team-leader') {
          yield { type: 'tool-call', toolCallId: 'spawn', toolName: 'spawn_subagent', input: { prompt: 'Task A', systemPrompt: 'Worker A' } };
          yield { type: 'tool-call', toolCallId: 'submit-leader', toolName: 'submit_result', input: { result: 'Team complete' } };
        } else if (!prior?.length) {
          expect(context.generationRunId).toBe('run-child-2');
          expect(context.parentDialogueRunId).toBe('run-child-1');
          yield { type: 'tool-call', toolCallId: 'ask', toolName: 'ask_parent', input: { question: 'Which contract?' } };
        } else {
          expect(JSON.stringify(prior)).toContain('Use the existing contract.');
          yield { type: 'tool-call', toolCallId: 'submit-worker', toolName: 'submit_result', input: { result: 'Worker answered' } };
        }
      })(),
    };
  };
  const { events, result } = await drain(
    adapter.executeTeamStream({ ...params, depth: 0, objective: 'Coordinate', suggestedTasks: ['Task A'], leaderSystemPrompt: 'Lead' }),
  );
  expect(begun).toHaveLength(2);
  expect(events.some((event) => event.type === 'subagent-answer' && event.answer === 'Use the existing contract.')).toBe(true);
  expect(result.results[0].text).toBe('Worker answered');
});

it('records aborted signals and returned cancellation as cancelled instead of failed', async () => {
  for (const scenario of ['signal-return', 'signal-throw', 'returned-cancelled'] as const) {
    const { adapter, params, finished } = fixture();
    const controller = new AbortController();
    (adapter as any).runSubagentTurns = async function* () {
      if (scenario !== 'returned-cancelled') controller.abort();
      if (scenario === 'signal-throw') throw new Error('Aborted by provider');
      return { text: 'Partial text', ...(scenario === 'returned-cancelled' ? { cancelled: true } : {}) };
    };
    const { events, result } = await drain(adapter.executeSubagentStream({ ...params, abortSignal: controller.signal }));
    expect(finished).toHaveLength(1);
    expect(finished[0].result.cancelled).toBe(true);
    expect(finished[0].error).toBeInstanceOf(Error);
    expect(result.cancelled).toBe(true);
    expect(events.some((event) => event.type === 'subagent-done')).toBe(false);
  }
});
