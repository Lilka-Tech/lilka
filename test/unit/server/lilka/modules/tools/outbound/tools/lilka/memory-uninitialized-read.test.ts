import { expect, it, mock } from 'bun:test';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';

function fixture(state: string | null) {
  const registered = new Map<string, any>();
  const principal = '00000000-0000-4000-8000-000000000001';
  let activeAccountId = principal;
  const callTool = mock(async () => {
    throw new Error('provider unavailable');
  });
  const beforeDispatch = mock(async () => {});
  const dispatch = async (input: { beforeCall?: () => Promise<void>; abortSignal?: AbortSignal }) => {
    // Model the gateway's store wait and its final authority/cancellation boundary.
    await beforeDispatch();
    input.abortSignal?.throwIfAborted();
    await input.beforeCall?.();
    return callTool();
  };
  const failure = mock(async () => {});
  const stage = mock(async () => {});
  const observation = mock(async () => state);
  new MemoryTools(
    {
      register: (name: string, tool: unknown) => registered.set(name, tool),
    } as any,
    {
      validateRead: async () => {},
      initializationState: observation,
      callTool: dispatch,
    } as any,
    { execute: async () => ({ activeAccountId }) } as any,
    {} as any,
    {} as any,
    {
      findOne: async () => ({
        triggerExecution: {
          curation: {
            principalId: principal,
            target: { type: 'user', id: principal },
            batchId: '00000000-0000-4000-8000-000000000002',
            policyVersion: 1,
          },
        },
      }),
    } as any,
    { authorize: async () => {}, recordProviderReadFailure: failure } as any,
    undefined,
    { assertDispatch: stage } as any,
  ).registerAll();
  return {
    callTool,
    failure,
    stage,
    observation,
    beforeDispatch,
    switchAccount: () => {
      activeAccountId = 'another-user';
    },
    read: (signal?: AbortSignal) =>
      registered.get('read_operational_memory').execute(
        {
          scopeType: 'user',
          operation: 'memory_search',
          arguments: { query: 'release' },
          __activeTaskId: 'task',
        },
        signal,
      ),
  };
}

it('executes operational reads against the provider even for a new store, without fabricating empty results', async () => {
  const f = fixture('new');
  await expect(f.read()).rejects.toThrow('provider operation failed');
  expect(f.callTool).toHaveBeenCalledTimes(1);
  expect(f.observation).not.toHaveBeenCalled();
  expect(f.failure).toHaveBeenCalledWith('task');
  expect(f.stage).toHaveBeenCalledWith('task', 'read_operational_memory');
});

it('preserves provider failures for all other lifecycle observations', async () => {
  for (const state of [null, 'unverified', 'write-started', 'ready', 'missing']) {
    const f = fixture(state);
    await expect(f.read()).rejects.toThrow('provider operation failed');
    expect(f.callTool).toHaveBeenCalledTimes(1);
    expect(f.failure).toHaveBeenCalledWith('task');
  }
});

it('reauthorizes after waiting for the store before dispatching a private read', async () => {
  const f = fixture('new');
  f.beforeDispatch.mockImplementation(async () => {
    f.switchAccount();
  });
  await expect(f.read()).rejects.toThrow();
  expect(f.callTool).not.toHaveBeenCalled();
  expect(f.failure).toHaveBeenCalledWith('task');
});

it('does not dispatch a private read after cancellation during the store wait', async () => {
  const f = fixture('new');
  const controller = new AbortController();
  f.beforeDispatch.mockImplementation(async () => {
    controller.abort();
  });
  await expect(f.read(controller.signal)).rejects.toThrow();
  expect(f.callTool).not.toHaveBeenCalled();
});
