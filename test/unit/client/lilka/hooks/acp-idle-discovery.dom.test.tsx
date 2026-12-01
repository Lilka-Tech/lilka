import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const ensure = mock(async (_input: Record<string, unknown>) => ({
  warmSessionId: 'fixture-session',
  status: 'ready',
  ok: true,
  configOptions: [
    {
      id: 'mode',
      name: 'Mode',
      type: 'select',
      currentValue: 'fixture',
      options: [{ value: 'fixture', name: 'Fixture' }],
    },
  ],
  modes: null,
  availableCommands: [],
}));
const release = mock(async () => ({ ok: true }));
mock.module('@/client/lilka/service', () => ({
  trpcClient: {
    acpRouter: {
      ensureWarmSession: { mutate: ensure },
      releaseWarmSession: { mutate: release },
      heartbeatWarmSession: { mutate: async () => ({ ok: true }) },
    },
  },
}));
const { createRoot } = await import('react-dom/client');
const { useAcpWarmSession } = await import('@/client/lilka/hooks/useAcpWarmSession');
const { AcpOptionsBar } = await import('@/client/lilka/features/chat/components/AcpOptionsBar/AcpOptionsBar');
const { setUiLanguage } = await import('@/client/lilka/i18n');
const scope = {
  projectId: 'project',
  conversationId: 'conversation',
  agentId: 'agent',
};
function Probe({ options = scope }: { options?: Parameters<typeof useAcpWarmSession>[0] } = {}) {
  const warm = useAcpWarmSession(options);
  return (
    <AcpOptionsBar
      agentId="agent"
      conversationId="conversation"
      acpProvider={{
        id: 'provider',
        name: 'Fixture',
        command: '/private/fixture',
      }}
      discovery={warm.discovery}
      warmStatus={warm.status}
      warmSessionId={warm.warmSessionId}
      onRefresh={warm.refresh}
    />
  );
}
it('opening/rerendering stays cold; one explicit accessible action discovers options exactly once', async () => {
  setUiLanguage('en');
  const container = browser.document.createElement('div');
  browser.document.body.append(container);
  const root = createRoot(container as any);
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => root.render(<Probe />));
    expect(ensure).toHaveBeenCalledTimes(0);
    const button = [...container.querySelectorAll('button')].find((x) => x.textContent === 'Load options');
    expect(button).toBeDefined();
    await act(async () => button!.click());
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(container.querySelector('select[aria-label="Mode"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Load options');
    await act(async () => root.render(<Probe />));
    expect(ensure).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
it('Portuguese idle action is visible while busy/unsupported preserve their existing controls', async () => {
  setUiLanguage('pt');
  const container = browser.document.createElement('div');
  browser.document.body.append(container);
  const root = createRoot(container as any);
  const refresh = mock(() => {});
  const props = {
    agentId: 'agent',
    acpProvider: {
      id: 'provider',
      name: 'Fixture',
      command: '/private/fixture',
    },
    discovery: null,
    onRefresh: refresh,
  };
  try {
    await act(async () => root.render(<AcpOptionsBar {...props} warmStatus="idle" />));
    expect(container.textContent).toContain('Carregar opções');
    for (const status of ['busy', 'unsupported', 'warming'] as const) {
      await act(async () => root.render(<AcpOptionsBar {...props} warmStatus={status} />));
      expect(container.textContent).not.toContain('Carregar opções');
    }
    expect(refresh).toHaveBeenCalledTimes(0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    setUiLanguage('en');
  }
});

it('manual discovery of A does not authorize speculative discovery when scope switches to B', async () => {
  setUiLanguage('en');
  const container = browser.document.createElement('div');
  browser.document.body.append(container);
  const root = createRoot(container as any);
  const before = ensure.mock.calls.length;
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Load options')!.click());
    expect(ensure.mock.calls.length - before).toBe(1);
    await act(async () => root.render(<Probe options={{ ...scope, conversationId: 'conversation-B' }} />));
    expect(ensure.mock.calls.length - before).toBe(1);
    expect(container.textContent).toContain('Load options');
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Load options')!.click());
    expect(ensure.mock.calls.length - before).toBe(2);
    expect(ensure.mock.calls.at(-1)?.[0]).toMatchObject({
      conversationId: 'conversation-B',
    });
    await act(async () => root.render(<Probe />));
    expect(ensure.mock.calls.length - before).toBe(2);
    expect(container.textContent).toContain('Load options');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

for (const [label, changed] of [
  ['other project', { projectId: 'project-B' }],
  ['other agent', { agentId: 'agent-B' }],
  ['missing project', { projectId: null }],
  ['missing agent', { agentId: null }],
  ['missing conversation', { conversationId: null }],
  ['disabled', { enabled: false }],
] as const) {
  it(`manual authority is consumed by ${label}; restoring A stays cold until a new click`, async () => {
    setUiLanguage('en');
    const container = browser.document.createElement('div');
    browser.document.body.append(container);
    const root = createRoot(container as any);
    const before = ensure.mock.calls.length;
    const load = () => [...container.querySelectorAll('button')].find((button) => button.textContent === 'Load options')!;
    try {
      await act(async () => root.render(<Probe options={{ ...scope, warmOnMount: false }} />));
      await act(async () => load().click());
      expect(ensure.mock.calls.length - before).toBe(1);
      await act(async () => root.render(<Probe options={{ ...scope, warmOnMount: false, ...changed }} />));
      expect(ensure.mock.calls.length - before).toBe(1);
      if (label.startsWith('missing') || label === 'disabled') {
        await act(async () => load().click());
        expect(ensure.mock.calls.length - before).toBe(1);
      }
      await act(async () => root.render(<Probe options={{ ...scope, warmOnMount: false }} />));
      expect(ensure.mock.calls.length - before).toBe(1);
      expect(container.textContent).toContain('Load options');
      await act(async () => load().click());
      expect(ensure.mock.calls.length - before).toBe(2);
      expect(ensure.mock.calls.at(-1)?.[0]).toMatchObject(scope);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
}
it('explicit warmOnMount remains opt-in compatible', async () => {
  const container = browser.document.createElement('div');
  browser.document.body.append(container);
  const root = createRoot(container as any);
  const before = ensure.mock.calls.length;
  try {
    await act(async () => root.render(<Probe options={{ ...scope, warmOnMount: true }} />));
    expect(ensure.mock.calls.length - before).toBe(1);
    expect(container.querySelector('select[aria-label="Mode"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
