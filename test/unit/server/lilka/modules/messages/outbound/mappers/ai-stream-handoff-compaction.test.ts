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

it('shrinks oversized userPrompt and instructionBlocks during mid-generation compaction so resumed stream stays within preflight budget', async () => {
  const mapper = new AiStreamMapper();
  let callIndex = 0;
  const capturedInputs: Array<{ messages: unknown[]; instructionBlocks?: Array<{ source: string; content: string }> }> = [];
  const build = mock(async (buildInput: any) => {
    // Enforce the real preflight budget check on every call (exactly like production buildStreamResult)
    mapper.assertWithinPreflightBudget(buildInput);
    callIndex += 1;
    capturedInputs.push({ messages: buildInput.messages, instructionBlocks: buildInput.instructionBlocks });
    if (callIndex === 1) {
      return {
        text: Promise.resolve(''),
        fullStream: (async function* () {
          yield { type: 'start-step' };
          yield { type: 'tool-call', toolName: 'execute_tools', toolCallId: 'c1', input: { name: 'create_task' } };
          yield { type: 'tool-result', toolName: 'execute_tools', toolCallId: 'c1', output: { success: true } };
          yield { type: 'finish-step', usage: { inputTokens: 15_000 }, finishReason: 'tool-calls' };
          yield { type: 'finish', finishReason: 'tool-calls' };
        })(),
      };
    }
    return {
      text: Promise.resolve('Resumed cleanly within budget.'),
      fullStream: (async function* () {
        yield { type: 'start-step' };
        yield { type: 'text-delta', id: 't1', text: 'Resumed cleanly within budget.' };
        yield { type: 'finish-step', usage: { inputTokens: 4_000 }, finishReason: 'stop' };
        yield { type: 'finish', finishReason: 'stop' };
      })(),
    };
  });
  mapper.buildStreamResult = build as any;

  const hugePrompt = `START_PROMPT ${'p'.repeat(30_000)} END_PROMPT`;
  const hugeOperational = `START_OP ${'o'.repeat(25_000)} END_OP`;
  const events: string[] = [];
  for await (const event of mapper.streamWithCompaction({
    buildInput: {
      settings: {},
      model: {} as any,
      systemPrompt: 'Agent system prompt',
      instructionBlocks: [{ source: 'operational', content: hugeOperational }],
      messages: [{ role: 'user', content: 'short resume message' }],
      tools: {},
      contextWindow: 16_000, // safe budget = 11,200 tokens (~26,880 chars at chars/2.4)
    },
    compactionService: {
      compact: mock(async () => ({ summary: '', retainedSteps: [], fallbackUsed: true })),
    } as any,
    userPrompt: hugePrompt,
  })) {
    events.push(event.type);
  }

  expect(build).toHaveBeenCalledTimes(2);
  expect(events).toContain('context-compaction-completed');
  expect(events).toContain('finish');
  // Second call stayed within preflight budget by shrinking prompt/instruction block rather than throwing AI_CONTEXT_BUDGET_EXCEEDED
  const secondPrompt = JSON.stringify(capturedInputs[1]?.messages ?? []);
  expect(secondPrompt.length).toBeLessThan(hugePrompt.length);
});
