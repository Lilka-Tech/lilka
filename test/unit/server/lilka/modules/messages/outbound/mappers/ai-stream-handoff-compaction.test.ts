import { expect, it, mock } from 'bun:test';
import { AiStreamMapper } from '@/server/lilka/messages/outbound/mappers/ai-stream.mapper';

it('does not compact or restart generation after an acknowledged handoff at the context threshold', async () => {
  const mapper = new AiStreamMapper();
  const build = mock(async () => ({
    text: Promise.resolve(''),
    fullStream: (async function* () {
      yield { type: 'tool-call', toolName: 'send_task', toolCallId: 'handoff', input: {} };
      yield { type: 'tool-result', toolName: 'send_task', toolCallId: 'handoff', output: { success: true } };
      yield { type: 'finish-step', usage: { inputTokens: 30000 }, finishReason: 'tool-calls' };
      yield { type: 'finish', finishReason: 'tool-calls' };
    })(),
  }));
  mapper.buildStreamResult = build as any;
  const compact = mock(async () => {
    throw new Error('Must not restart after routing');
  });
  const events: string[] = [];
  for await (const event of mapper.streamWithCompaction({
    buildInput: {
      settings: {},
      model: {} as any,
      messages: [{ role: 'user', content: 'fixture' }],
      tools: {},
      contextWindow: 16384,
    },
    compactionService: { compact } as any,
    userPrompt: 'fixture',
  }))
    events.push(event.type);
  expect(events).toEqual(['tool-call', 'tool-result', 'finish-step', 'finish']);
  expect(build).toHaveBeenCalledTimes(1);
  expect(compact).not.toHaveBeenCalled();
});

it('recognizes send_task invoked via execute_tools as a handoff and skips compaction/restart', async () => {
  const mapper = new AiStreamMapper();
  const build = mock(async () => ({
    text: Promise.resolve(''),
    fullStream: (async function* () {
      yield {
        type: 'tool-call',
        toolName: 'execute_tools',
        toolCallId: 'proxy-handoff',
        input: { name: 'send_task', args: { targetStepId: 'review', instruction: 'verify fix' } },
      };
      yield {
        type: 'tool-result',
        toolName: 'execute_tools',
        toolCallId: 'proxy-handoff',
        output: { success: true, targetStepId: 'review' },
      };
      yield { type: 'finish-step', usage: { inputTokens: 30000 }, finishReason: 'tool-calls' };
      yield { type: 'finish', finishReason: 'tool-calls' };
    })(),
  }));
  mapper.buildStreamResult = build as any;
  const compact = mock(async () => {
    throw new Error('Must not restart after proxied send_task handoff');
  });
  const events: string[] = [];
  for await (const event of mapper.streamWithCompaction({
    buildInput: {
      settings: {},
      model: {} as any,
      messages: [{ role: 'user', content: 'fixture' }],
      tools: {},
      contextWindow: 16384,
    },
    compactionService: { compact } as any,
    userPrompt: 'fixture',
  }))
    events.push(event.type);
  expect(events).toEqual(['tool-call', 'tool-result', 'finish-step', 'finish']);
  expect(build).toHaveBeenCalledTimes(1);
  expect(compact).not.toHaveBeenCalled();
});

it('retries automatically when the model emits an empty finishReason stop right after a tool result', async () => {
  const mapper = new AiStreamMapper();
  let callIndex = 0;
  const receivedMessages: unknown[] = [];
  const build = mock(async (buildInput: { messages: unknown[] }) => {
    callIndex += 1;
    receivedMessages.push(buildInput.messages);
    if (callIndex === 1) {
      return {
        text: Promise.resolve(''),
        response: Promise.resolve({
          messages: [
            { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'execute_tools', input: {} }] },
            { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'execute_tools', output: { ok: true } }] },
            { role: 'assistant', content: '' },
          ],
        }),
        fullStream: (async function* () {
          yield { type: 'start-step' };
          yield { type: 'tool-call', toolName: 'execute_tools', toolCallId: 'c1', input: {} };
          yield { type: 'tool-result', toolName: 'execute_tools', toolCallId: 'c1', output: { ok: true } };
          yield { type: 'finish-step', usage: { inputTokens: 4000 }, finishReason: 'tool-calls' };
          yield { type: 'start-step' };
          yield { type: 'finish-step', usage: { inputTokens: 5000 }, finishReason: 'stop' };
          yield { type: 'finish', finishReason: 'stop' };
        })(),
      };
    }
    return {
      text: Promise.resolve('Completed the task cleanly.'),
      fullStream: (async function* () {
        yield { type: 'start-step' };
        yield { type: 'text-delta', id: 't1', text: 'Completed the task cleanly.' };
        yield { type: 'finish-step', usage: { inputTokens: 5500 }, finishReason: 'stop' };
        yield { type: 'finish', finishReason: 'stop' };
      })(),
    };
  });
  mapper.buildStreamResult = build as any;

  const events: string[] = [];
  const texts: string[] = [];
  for await (const event of mapper.streamWithCompaction({
    buildInput: {
      settings: {},
      model: {} as any,
      messages: [{ role: 'user', content: 'implement feature' }],
      tools: {},
      contextWindow: 100_000,
    },
    compactionService: { compact: mock(async () => ({ summary: '' })) } as any,
    userPrompt: 'implement feature',
  })) {
    events.push(event.type);
    if (event.type === 'text-delta') texts.push(event.text);
  }

  expect(build).toHaveBeenCalledTimes(2);
  expect(texts).toEqual(['Completed the task cleanly.']);
  expect(events.filter((type) => type === 'finish')).toHaveLength(1);
  // Trailing empty assistant message is stripped before appending the continuation user nudge.
  const secondCallMessages = receivedMessages[1] as Array<{ role: string; content: unknown }>;
  expect(secondCallMessages.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'user']);
});
