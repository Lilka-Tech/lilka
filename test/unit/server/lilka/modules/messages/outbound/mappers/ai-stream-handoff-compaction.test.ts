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
