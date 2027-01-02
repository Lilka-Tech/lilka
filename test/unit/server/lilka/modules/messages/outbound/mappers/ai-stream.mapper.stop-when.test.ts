import { afterAll, describe, expect, it, mock, spyOn } from 'bun:test';
import * as ai from 'ai';

const streamTextMock = mock((_input: Record<string, unknown>) => ({
  fullStream: (async function* () {})(),
  text: Promise.resolve(''),
}));

const streamSpy = spyOn(ai, 'streamText').mockImplementation(streamTextMock as never);
const stepSpy = spyOn(ai, 'stepCountIs').mockImplementation(((count: number) => ({ kind: 'step-count-is', count })) as never);
afterAll(() => {
  streamSpy.mockRestore();
  stepSpy.mockRestore();
});

describe('AiStreamMapper buildStreamResult', () => {
  it('uses stopWhen stepCountIs for multi-step tool loops (AI SDK v6)', async () => {
    const { AiStreamMapper, MAX_AGENT_STREAM_STEPS } = await import('@/server/lilka/messages/outbound/mappers/ai-stream.mapper');
    const mapper = new AiStreamMapper();

    await mapper.buildStreamResult({
      settings: { temperature: 0.2 },
      model: { modelId: 'test-model' } as never,
      messages: [{ role: 'user', content: 'hello' }],
      tools: {},
      systemPrompt: 'system',
    });

    expect(streamTextMock).toHaveBeenCalledTimes(1);
    const call = streamTextMock.mock.calls[0]?.[0] as {
      stopWhen?: Array<{ kind?: string; count?: number } | ((input: unknown) => boolean)>;
      experimental_continueSteps?: boolean;
      maxSteps?: number;
    };
    expect(call.stopWhen).toBeArray();
    expect(call.stopWhen).toContainEqual({ kind: 'step-count-is', count: MAX_AGENT_STREAM_STEPS });
    expect(call.stopWhen).toHaveLength(4);
    expect(call.experimental_continueSteps).toBeUndefined();
    expect(call.maxSteps).toBeUndefined();
    expect(MAX_AGENT_STREAM_STEPS).toBe(1_000);
  });

  it('forwards a portable required tool choice with the active tool restriction', async () => {
    const { AiStreamMapper } = await import('@/server/lilka/messages/outbound/mappers/ai-stream.mapper');
    const mapper = new AiStreamMapper();

    await mapper.buildStreamResult({
      settings: { temperature: 0.2 },
      model: { modelId: 'test-model' } as never,
      messages: [{ role: 'user', content: 'handoff' }],
      tools: { send_task: {} as never, execute_tools: {} as never, search_tools: {} as never },
      toolChoice: 'required',
      activeTools: ['send_task'],
    });

    const call = streamTextMock.mock.calls.at(-1)?.[0] as {
      toolChoice?: string;
      activeTools?: string[];
      tools: Record<string, unknown>;
      stopWhen: Array<unknown>;
    };
    expect(call.toolChoice).toBe('required');
    expect(call.activeTools).toEqual(['send_task']);
    expect(Object.keys(call.tools)).toEqual(['send_task']);
    expect(call.stopWhen).toHaveLength(6);
    const stopOnSuccess = call.stopWhen.at(-2) as (input: unknown) => boolean;
    const stopOnHookBlocked = call.stopWhen.at(-1) as (input: unknown) => boolean;
    expect(
      stopOnSuccess({
        steps: [
          {
            toolCalls: [{ toolName: 'send_task', toolCallId: 'handoff' }],
            toolResults: [{ toolName: 'send_task', toolCallId: 'handoff', output: { success: true } }],
          },
        ],
      }),
    ).toBe(true);
    expect(
      stopOnSuccess({
        steps: [
          {
            toolCalls: [{ toolName: 'execute_tools', toolCallId: 'proxy-handoff', input: { name: 'send_task', args: {} } }],
            toolResults: [{ toolName: 'execute_tools', toolCallId: 'proxy-handoff', output: { success: true } }],
          },
        ],
      }),
    ).toBe(true);
    expect(
      stopOnHookBlocked({
        steps: [
          {
            toolCalls: [{ toolName: 'send_task', toolCallId: 'blocked' }],
            toolResults: [{ toolName: 'send_task', toolCallId: 'blocked', output: { success: false, code: 'HOOK_BLOCKED', error: 'Queue follow-up first' } }],
          },
        ],
      }),
    ).toBe(true);
    expect(
      stopOnHookBlocked({
        steps: [
          {
            toolCalls: [{ toolName: 'send_task', toolCallId: 'bad-target' }],
            toolResults: [
              { toolName: 'send_task', toolCallId: 'bad-target', output: { success: false, code: 'INVALID_DESTINATION', error: 'Unknown target' } },
            ],
          },
        ],
      }),
    ).toBe(false);
  });

  it('does not attach hook-blocked early stop when full station tools remain enabled', async () => {
    const { AiStreamMapper } = await import('@/server/lilka/messages/outbound/mappers/ai-stream.mapper');
    const mapper = new AiStreamMapper();

    await mapper.buildStreamResult({
      settings: { temperature: 0.2 },
      model: { modelId: 'test-model' } as never,
      messages: [{ role: 'user', content: 'work' }],
      tools: { send_task: {} as never, execute_tools: {} as never },
    });

    const call = streamTextMock.mock.calls.at(-1)?.[0] as { stopWhen: Array<unknown> };
    expect(call.stopWhen).toHaveLength(5);
  });
});

it('stops a scoped team only after a correlated accepted submit result', async () => {
  const { AiStreamMapper } = await import('@/server/lilka/messages/outbound/mappers/ai-stream.mapper');
  await new AiStreamMapper().buildStreamResult({
    settings: {},
    model: { modelId: 'team-model' } as never,
    messages: [],
    tools: { submit_result: {} as never },
    stopAfterAcceptedSubmit: true,
  });
  const call = streamTextMock.mock.calls.at(-1)?.[0] as { stopWhen: Array<unknown> };
  const stop = call.stopWhen.at(-1) as (input: unknown) => boolean;
  const toolCalls = [{ toolName: 'submit_result', toolCallId: 'submit' }];
  const check = (output: unknown, name = 'submit_result', id = 'submit') =>
    stop({ steps: [{ toolCalls, toolResults: [{ toolName: name, toolCallId: id, output }] }] });
  expect(stop({ steps: [{ toolCalls }] })).toBe(false);
  expect(check({ accepted: false })).toBe(false);
  expect(check({ accepted: true }, 'other_tool')).toBe(false);
  expect(check({ accepted: true }, 'submit_result', 'unrelated')).toBe(false);
  expect(check({ accepted: true })).toBe(true);
});
