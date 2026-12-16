import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { UseAcpWarmSessionOptions, UseAcpWarmSessionReturn } from '@/client/lilka/hooks/useAcpWarmSession';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
});

function ready(warmSessionId: string) {
  return {
    warmSessionId,
    providerName: 'Cursor',
    status: 'ready',
    ok: true,
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        type: 'select',
        currentValue: 'local',
        options: [],
      },
    ],
    modes: null,
    availableCommands: [],
  };
}

const ensure = mock(async () => ready('session-1'));
const release = mock(async () => ({ ok: true }));
const heartbeat = mock(async (): Promise<{ ok: boolean; snapshot?: ReturnType<typeof ready> }> => ({ ok: true }));
mock.module('@/client/lilka/service', () => ({
  trpcClient: {
    acpRouter: {
      ensureWarmSession: { mutate: ensure },
      releaseWarmSession: { mutate: release },
      heartbeatWarmSession: { mutate: heartbeat },
    },
  },
}));
const { createRoot } = await import('react-dom/client');
const { useAcpWarmSession } = await import('@/client/lilka/hooks/useAcpWarmSession');

const scope: UseAcpWarmSessionOptions = {
  projectId: 'project',
  conversationId: 'chat-1',
  agentId: 'agent',
  workspaceCwd: '/workspace',
  warmOnMount: true,
};
const roots: ReturnType<typeof createRoot>[] = [];
function mount() {
  const container = browser.document.createElement('div');
  browser.document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  let state: UseAcpWarmSessionReturn;
  function Probe(options: UseAcpWarmSessionOptions) {
    state = useAcpWarmSession(options);
    return (
      <span>
        {state.status}:{state.warmSessionId}
      </span>
    );
  }
  return {
    read: () => state,
    unmount: async () =>
      act(async () => {
        roots.splice(roots.indexOf(root), 1);
        root.unmount();
      }),
    render: async (options = scope) => act(async () => root.render(<Probe {...options} />)),
  };
}
function pendingResult() {
  let resolve!: (value: ReturnType<typeof ready>) => void;
  const promise = new Promise<ReturnType<typeof ready>>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  await new Promise((resolve) => setTimeout(resolve, 280));
  ensure.mockReset();
  ensure.mockImplementation(async () => ready('session-1'));
  release.mockClear();
  heartbeat.mockReset();
  heartbeat.mockImplementation(async () => ({ ok: true }));
  browser.document.body.innerHTML = '';
});

it('warms the configured scope and preserves native options during a same-scope reconnect', async () => {
  const probe = mount();
  await probe.render();
  expect(ensure).toHaveBeenCalledWith({
    projectId: 'project',
    conversationId: 'chat-1',
    agentId: 'agent',
    workspaceCwd: '/workspace',
  });
  expect(probe.read().status).toBe('ready');
  expect(probe.read().warmSessionId).toBe('session-1');
  const options = probe.read().discovery;
  const next = pendingResult();
  ensure.mockImplementationOnce(() => next.promise);
  await act(async () => probe.read().refresh());
  expect(release).toHaveBeenCalledWith({ warmSessionId: 'session-1' });
  expect(probe.read().discovery).toBe(options);
  expect(probe.read().status).toBe('ready');
  await act(async () => next.resolve(ready('session-2')));
  expect(probe.read().warmSessionId).toBe('session-2');
});

it('discards and releases a late result from the previous conversation', async () => {
  const stale = pendingResult();
  ensure.mockImplementationOnce(() => stale.promise);
  const probe = mount();
  await probe.render();
  await probe.render({ ...scope, conversationId: 'chat-2' });
  expect(probe.read().warmSessionId).toBe('session-1');
  await act(async () => stale.resolve(ready('stale-session')));
  expect(release).toHaveBeenCalledWith({ warmSessionId: 'stale-session' });
  expect(probe.read().warmSessionId).toBe('session-1');
  expect(probe.read().status).toBe('ready');
});

it('releases the old ready session after switching conversations while retaining the new one', async () => {
  const probe = mount();
  await probe.render();
  ensure.mockImplementationOnce(async () => ready('session-2'));
  await probe.render({ ...scope, conversationId: 'chat-2' });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 280));
  });
  expect(release).toHaveBeenCalledWith({ warmSessionId: 'session-1' });
  expect(release).not.toHaveBeenCalledWith({ warmSessionId: 'session-2' });
  expect(probe.read().warmSessionId).toBe('session-2');
});

it('does not release a session reused by the active scope before delayed cleanup runs', async () => {
  const probe = mount();
  await probe.render();
  await probe.render({ ...scope, conversationId: 'chat-2' });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 280));
  });
  expect(release).not.toHaveBeenCalled();
  expect(probe.read().warmSessionId).toBe('session-1');
});

it('keeps the returning scope session alive while its reused response is delayed past cleanup', async () => {
  const probe = mount();
  await probe.render();
  ensure.mockImplementationOnce(async () => ready('session-2'));
  await probe.render({ ...scope, conversationId: 'chat-2' });
  const reused = pendingResult();
  ensure.mockImplementationOnce(() => reused.promise);
  await probe.render(scope);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 280));
  });
  expect(release).toHaveBeenCalledWith({ warmSessionId: 'session-2' });
  expect(release).not.toHaveBeenCalledWith({ warmSessionId: 'session-1' });
  await act(async () => reused.resolve(ready('session-1')));
  expect(probe.read().warmSessionId).toBe('session-1');
  expect(probe.read().status).toBe('ready');
  expect(release).not.toHaveBeenCalledWith({ warmSessionId: 'session-1' });
});

it('releases a deferred old session when the returning scope receives a different session', async () => {
  const probe = mount();
  await probe.render();
  ensure.mockImplementationOnce(async () => ready('session-2'));
  await probe.render({ ...scope, conversationId: 'chat-2' });
  const replacement = pendingResult();
  ensure.mockImplementationOnce(() => replacement.promise);
  await probe.render(scope);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 280));
  });
  await act(async () => replacement.resolve(ready('session-3')));
  expect(release).toHaveBeenCalledWith({ warmSessionId: 'session-1' });
  expect(release).not.toHaveBeenCalledWith({ warmSessionId: 'session-3' });
  expect(probe.read().warmSessionId).toBe('session-3');
});

it('releases deferred sessions on unmount even when ensure never finishes, then releases its late result', async () => {
  const probe = mount();
  await probe.render();
  ensure.mockImplementationOnce(async () => ready('session-2'));
  await probe.render({ ...scope, conversationId: 'chat-2' });
  const pending = pendingResult();
  ensure.mockImplementationOnce(() => pending.promise);
  await probe.render(scope);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 280));
  });
  expect(release).not.toHaveBeenCalledWith({ warmSessionId: 'session-1' });
  await probe.unmount();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 280));
  });
  expect(release).toHaveBeenCalledWith({ warmSessionId: 'session-1' });
  await act(async () => pending.resolve(ready('late-session')));
  expect(release).toHaveBeenCalledWith({ warmSessionId: 'late-session' });
});

it('releases the deferred old session when a returning scope request fails', async () => {
  const probe = mount();
  await probe.render();
  ensure.mockImplementationOnce(async () => ready('session-2'));
  await probe.render({ ...scope, conversationId: 'chat-2' });
  let reject!: (error: Error) => void;
  ensure.mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  await probe.render(scope);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 280));
  });
  await act(async () => reject(new Error('offline failure')));
  expect(probe.read().status).toBe('error');
  expect(release).toHaveBeenCalledWith({ warmSessionId: 'session-1' });
});

it('unblocks options after a busy session finishes without releasing its process', async () => {
  ensure.mockImplementationOnce(async () => ({ ...ready('session-1'), status: 'busy' }));
  const probe = mount();
  await probe.render();
  expect(probe.read().status).toBe('busy');
  heartbeat.mockImplementationOnce(async () => ({ ok: true, snapshot: ready('session-1') }));
  await act(async () => probe.read().synchronize());
  expect(probe.read().status).toBe('ready');
  expect(release).not.toHaveBeenCalled();
});

it('ignores a late heartbeat from the previous conversation', async () => {
  const probe = mount();
  await probe.render();
  let resolve!: (value: { ok: boolean; snapshot: ReturnType<typeof ready> }) => void;
  heartbeat.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await act(async () => probe.read().synchronize());
  ensure.mockImplementationOnce(async () => ready('session-2'));
  await probe.render({ ...scope, conversationId: 'chat-2' });
  await act(async () => resolve({ ok: true, snapshot: { ...ready('session-1'), status: 'busy' } }));
  expect(probe.read().warmSessionId).toBe('session-2');
  expect(probe.read().status).toBe('ready');
});

it('ignores older heartbeat responses after a newer synchronization', async () => {
  const probe = mount();
  await probe.render();
  let resolve!: (value: { ok: boolean; snapshot: ReturnType<typeof ready> }) => void;
  heartbeat.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await act(async () => probe.read().synchronize());
  heartbeat.mockImplementationOnce(async () => ({ ok: true, snapshot: ready('session-1') }));
  await act(async () => probe.read().synchronize());
  await act(async () => resolve({ ok: true, snapshot: { ...ready('session-1'), status: 'busy' } }));
  expect(probe.read().status).toBe('ready');
});

it('does not overwrite an option change with an earlier heartbeat snapshot', async () => {
  const probe = mount();
  await probe.render();
  let resolve!: (value: { ok: boolean; snapshot: ReturnType<typeof ready> }) => void;
  heartbeat.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await act(async () => probe.read().synchronize());
  const updated = { ...probe.read().discovery!, configOptions: [] };
  await act(async () => probe.read().patchDiscovery(updated));
  await act(async () => resolve({ ok: true, snapshot: ready('session-1') }));
  expect(probe.read().discovery?.configOptions).toEqual([]);
});

it('distinguishes a missing optional warm-session procedure from an unavailable ACP session', async () => {
  ensure.mockImplementation(async () => {
    throw Object.assign(new Error('No "mutation"-procedure on path "acpRouter.ensureWarmSession"'), { data: { code: 'NOT_FOUND' } });
  });
  const probe = mount();
  await probe.render();
  expect(probe.read().status).toBe('unsupported');
  expect(probe.read().discovery).toBeNull();
  expect(probe.read().warmSessionId).toBeNull();
});

it('keeps real provider/session, authorization, and transport failures visible as errors', async () => {
  const failures = [
    Object.assign(new Error('Session not found'), { data: { code: 'NOT_FOUND' } }),
    Object.assign(new Error('Access denied'), { data: { code: 'FORBIDDEN' } }),
    new Error('Network failed'),
    Object.assign(new Error('No procedure found on path otherRouter.missing'), { data: { code: 'NOT_FOUND' } }),
  ];
  for (const failure of failures) {
    ensure.mockImplementation(async () => {
      throw failure;
    });
    const probe = mount();
    await probe.render();
    expect(probe.read().status).toBe('error');
    expect(probe.read().discovery?.ok).toBe(false);
    await probe.unmount();
  }
  ensure.mockImplementation(async () => ({ ...ready('failed-session'), ok: false, status: 'error' }));
  const probe = mount();
  await probe.render();
  expect(probe.read().status).toBe('error');
  expect(probe.read().discovery?.ok).toBe(false);
});

it('auto-warms by default for Home (projectId: null) and transitions error -> warming on manual refresh', async () => {
  const probe = mount();
  ensure.mockImplementationOnce(async () => ({ ...ready('failed-home'), ok: false, status: 'error', error: 'Auth required' }) as any);
  await probe.render({ projectId: null, conversationId: 'home-chat', agentId: 'lilkagent' });
  expect(ensure).toHaveBeenCalledWith({
    projectId: null,
    conversationId: 'home-chat',
    agentId: 'lilkagent',
    workspaceCwd: undefined,
  });
  expect(probe.read().status).toBe('error');

  const retry = pendingResult();
  ensure.mockImplementationOnce(() => retry.promise);
  await act(async () => probe.read().refresh());
  expect(probe.read().status).toBe('warming');
  expect(probe.read().discovery).toBeNull();

  await act(async () => retry.resolve(ready('home-session-2')));
  expect(probe.read().status).toBe('ready');
  expect(probe.read().warmSessionId).toBe('home-session-2');
});
