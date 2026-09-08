import { expect, it, mock } from 'bun:test';
import { MemoryTools } from '@/server/lilka/tools/outbound/tools/lilka/memory.tools';

function fixture(state: string | null) {
  const registered = new Map<string, any>();
  const principal = '00000000-0000-4000-8000-000000000001';
  let activeAccountId = principal;
  const callTool = mock(async () => {
    throw new Error('provider unavailable');
  });
  const failure = mock(async () => {});
  const stage = mock(async () => {});
  const observation = mock(async () => state);
  new MemoryTools(
    { register: (name: string, tool: unknown) => registered.set(name, tool) } as any,
    { validateRead: async () => {}, initializationState: observation, callTool } as any,
    { execute: async () => ({ activeAccountId }) } as any,
    {} as any,
    {} as any,
    {
      findOne: async () => ({
        triggerExecution: {
          curation: { principalId: principal, target: { type: 'user', id: principal }, batchId: '00000000-0000-4000-8000-000000000002', policyVersion: 1 },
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
    switchAccount: () => {
      activeAccountId = 'another-user';
    },
    read: (signal?: AbortSignal) =>
      registered.get('read_investigative_memory').execute({ scopeType: 'user', operation: 'mempalace_status', __activeTaskId: 'task' }, signal),
  };
}

it('returns an explicit unexecuted read, never a fabricated empty search or provider coverage failure', async () => {
  const f = fixture('new');
  const result = await f.read();
  expect(result).toMatchObject({
    success: false,
    code: 'MEMORY_STORE_NOT_INITIALIZED',
    providerCalled: false,
    storeLifecycle: { source: 'lilka', state: 'new' },
  });
  expect(result).not.toHaveProperty('results');
  expect(f.callTool).not.toHaveBeenCalled();
  expect(f.failure).not.toHaveBeenCalled();
  expect(f.stage).toHaveBeenCalledWith('task', 'read_investigative_memory');
});

it('preserves provider failures for all other lifecycle observations', async () => {
  for (const state of [null, 'unverified', 'write-started', 'ready', 'missing']) {
    const f = fixture(state);
    await expect(f.read()).rejects.toThrow('provider operation failed');
    expect(f.callTool).toHaveBeenCalledTimes(1);
    expect(f.failure).toHaveBeenCalledWith('task');
  }
});

it('reauthorizes after awaiting lifecycle observation before publishing metadata', async () => {
  const f = fixture('new');
  f.observation.mockImplementation(async () => {
    f.switchAccount();
    return 'new';
  });
  await expect(f.read()).rejects.toThrow();
  expect(f.callTool).not.toHaveBeenCalled();
  expect(f.failure).toHaveBeenCalledWith('task');
});

it('does not publish initialization metadata after cancellation during observation', async () => {
  const f = fixture('new');
  const controller = new AbortController();
  f.observation.mockImplementation(async () => {
    controller.abort();
    return 'new';
  });
  await expect(f.read(controller.signal)).rejects.toThrow();
  expect(f.callTool).not.toHaveBeenCalled();
});
