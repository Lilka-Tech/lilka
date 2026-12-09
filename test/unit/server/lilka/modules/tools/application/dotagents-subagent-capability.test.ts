import { describe, expect, it } from 'bun:test';
import { SubagentMessageDispatcherContract } from '@/server/lilka/messages/domain/contracts/subagent-message-dispatcher.contract';
import { DotAgentsSubagentCapabilityService } from '@/server/lilka/tools/application/services/dotagents-subagent-capability.service';
import type { ToolExecutionScope } from '@/server/lilka/tools/domain/types/tool.types';

const dispatcher = {
  inspectDelivery: async (input: Record<string, unknown>) => ({ inspected: input }),
  dispatch: async (input: Record<string, unknown>) => ({ dispatched: input }),
  askParentFromChild: async (input: Record<string, unknown>) => ({ answer: `answer to ${input.question}` }),
} as unknown as SubagentMessageDispatcherContract;

function capability(service?: SubagentMessageDispatcherContract) {
  const moduleRef = {
    get: (token: unknown) => {
      if (token === SubagentMessageDispatcherContract && service) return service;
      throw new Error('not found');
    },
  };
  return new DotAgentsSubagentCapabilityService(moduleRef as never);
}

const scope = (overrides: Partial<ToolExecutionScope> = {}): ToolExecutionScope => ({
  conversationId: 'parent-conversation',
  memoryPrincipal: 'account-1',
  subagent: { currentDepth: 1, generationRunId: 'run-1' },
  ...overrides,
});

describe('DotAgentsSubagentCapabilityService', () => {
  it('inspects a delivery receipt with the caller conversation and account principal', async () => {
    const api = capability(dispatcher).build(scope()) as { inspectDelivery: (input: unknown) => Promise<unknown> };

    expect(await api.inspectDelivery({ subagentId: 'child-1', receiptId: 'receipt-1' })).toEqual({
      inspected: { callerConversationId: 'parent-conversation', subagentId: 'child-1', receiptId: 'receipt-1', accountUserId: 'account-1' },
    });
  });

  it('rejects inspection without an owning conversation or identities', async () => {
    const api = capability(dispatcher).build(scope({ conversationId: null })) as { inspectDelivery: (input: unknown) => Promise<unknown> };

    await expect(api.inspectDelivery({ subagentId: 'child-1', receiptId: 'receipt-1' })).rejects.toThrow('owning conversation');
  });

  it('prefers the in-process delegation context when the turn provides one', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const api = capability(dispatcher).build(
      scope({
        subagent: {
          discovery: {
            executeSubagent: async (name, args) => {
              calls.push([name, args]);
              return { accepted: true };
            },
          },
        },
      }),
    ) as { submitResult: (input: unknown) => Promise<unknown> };

    expect(await api.submitResult({ result: 'done' })).toEqual({ accepted: true, control: 'submit_result' });
    expect(calls).toEqual([['submit_result', { result: 'done' }]]);
  });

  it('routes message_subagent through the dispatcher when no delegation context exists', async () => {
    const api = capability(dispatcher).build(scope()) as { message: (input: unknown) => Promise<unknown> };

    const result = (await api.message({ subagentId: 'child-1', message: 'continue' })) as { dispatched: Record<string, unknown> };
    expect(result.dispatched).toMatchObject({
      callerConversationId: 'parent-conversation',
      subagentId: 'child-1',
      message: 'continue',
      accountUserId: 'account-1',
    });
    expect(String(result.dispatched.operationId).startsWith('run-1:message:child-1:')).toBe(true);
  });

  it('asks the parent through the dispatcher and falls back when there is no reply', async () => {
    const api = capability(dispatcher).build(scope()) as { askParent: (input: unknown) => Promise<unknown> };

    expect(await api.askParent({ question: 'which lane?' })).toEqual({ text: 'answer to which lane?' });

    const silent = capability({ ...dispatcher, askParentFromChild: async () => null } as never).build(scope()) as {
      askParent: (input: unknown) => Promise<unknown>;
    };
    expect(await silent.askParent({ question: 'which lane?' })).toEqual({ text: 'Proceed using your best judgement.' });
  });

  it('packages ask_parent as a pending control when the turn loop can pause', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const api = capability(dispatcher).build(
      scope({
        subagent: {
          discovery: {
            pauseParent: true,
            executeSubagent: async (name, args) => {
              calls.push([name, args]);
            },
          },
        },
      }),
    ) as { askParent: (input: unknown) => Promise<unknown> };

    const result = (await api.askParent({ question: 'which lane?', context: 'two options' })) as Record<string, unknown>;
    expect(result).toMatchObject({ control: 'ask_parent', question: 'which lane?', context: 'two options', status: 'pending' });
    expect(typeof result.questionId).toBe('string');
    expect(calls).toEqual([]);
  });

  it('streams a spawn through the delegation context and keeps the terminal result', async () => {
    const api = capability(dispatcher).build(
      scope({
        subagent: {
          discovery: {
            executeSubagent: async () => {
              throw new Error('the blocking path must not run when streaming is available');
            },
            streamSubagent: async function* (_name, args) {
              yield { type: 'subagent-text-delta', subagentId: 'worker', depth: 2, text: 'working' };
              return { text: `done ${args.prompt}` };
            },
          },
        },
      }),
    ) as { spawn: (input: unknown) => AsyncGenerator<unknown, unknown, unknown> };

    const stream = api.spawn({ prompt: 'p' });
    expect((await stream.next()).value).toEqual({
      subagentEvent: { type: 'subagent-text-delta', subagentId: 'worker', depth: 2, text: 'working' },
    });
    // The terminal result is the last yielded value: the SDK uses it as the tool result.
    expect((await stream.next()).value).toEqual({ text: 'done p' });
    expect((await stream.next()).done).toBe(true);
  });

  it('launches a spawn in the background when the leader runtime owns concurrency', async () => {
    const launched: Array<Record<string, unknown>> = [];
    const api = capability(dispatcher).build(
      scope({
        subagent: {
          discovery: {
            executeSubagent: async () => {
              throw new Error('a background spawn must not block on the worker');
            },
            workerRuntime: {
              launch: async (args) => {
                launched.push(args);
                return { workerId: 'worker-1', status: 'running' };
              },
            },
          },
        },
      }),
    ) as { spawn: (input: unknown) => Promise<unknown> };

    expect(await api.spawn({ prompt: 'p', systemPrompt: 's' })).toEqual({ workerId: 'worker-1', status: 'running' });
    expect(launched).toEqual([{ prompt: 'p', systemPrompt: 's' }]);
  });

  it('requires a delegation context to spawn', async () => {
    const api = capability(dispatcher).build(scope()) as { spawn: (input: unknown) => AsyncGenerator<unknown> };

    await expect(api.spawn({ prompt: 'p', systemPrompt: 's' }).next()).rejects.toThrow('subagent-capable turn');
  });

  it('delegates spawn to the in-process context', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const api = capability(dispatcher).build(
      scope({
        subagent: {
          discovery: {
            executeSubagent: async (name, args) => {
              calls.push([name, args]);
              return { text: 'child result' };
            },
          },
        },
      }),
    ) as { spawn: (input: unknown) => AsyncGenerator<unknown> };

    const stream = api.spawn({ prompt: 'p', systemPrompt: 's' });
    let last: unknown;
    let next = await stream.next();
    while (!next.done) {
      last = next.value;
      next = await stream.next();
    }
    expect(last).toEqual({ text: 'child result' });
    expect(calls).toEqual([['spawn_subagent', { prompt: 'p', systemPrompt: 's' }]]);
  });
});
