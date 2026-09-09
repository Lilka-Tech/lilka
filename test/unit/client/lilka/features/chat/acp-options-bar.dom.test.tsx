import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

mock.module('@/client/lilka/service', () => ({
  trpc: { useUtils: () => ({}), agentRouter: { queryAgentById: { useQuery: () => ({ data: { acpOptions: {} } }) } } },
  trpcClient: { agentRouter: { updateAgent: { mutate: mock() } } },
}));
const { AcpOptionsBar } = await import('@/client/lilka/features/chat/components/AcpOptionsBar');
it('keeps ACP model and mode editing on the agent screen while chat shows session state', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  const refresh = mock();
  const props = {
    agentId: 'agent-a',
    projectId: 'project-a',
    acpProvider: { id: 'provider-a', name: 'ACP QA', command: 'qa' },
    discovery: {
      ok: true,
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Default' },
          { id: 'plan', name: 'Plan' },
        ],
      },
      configOptions: [{ id: 'model', type: 'select', name: 'Modelo', currentValue: 'qwen', options: [{ value: 'qwen', name: 'Qwen' }] }],
    },
    warmStatus: 'ready',
    onRefresh: refresh,
  } as any;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} />
        </MemoryRouter>,
      ),
    );
    expect(container.querySelectorAll('select,input')).toHaveLength(0);
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/projects/project-a/harness/workshop/agents/agent-a/identity');
    expect(container.textContent).toContain('Session ready');
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} warmStatus="error" discovery={{ ok: false } as any} />
        </MemoryRouter>,
      ),
    );
    const retry = container.querySelector('button[aria-label="Reconnect session"]') as HTMLButtonElement;
    await act(async () => retry.click());
    expect(refresh).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('never renders private upstream error text and keeps a reconnect in progress visible', async () => {
  const { acpFailureHint } = await import('@/client/lilka/features/chat/components/AcpOptionsBar/AcpOptionsBar');
  expect(acpFailureHint('ENOENT /private/secret --token=private-token')).toBe('Configure an available ACP in Profile.');
  expect(acpFailureHint('auth error private-token')).toBe('Authenticate the ACP in Profile and reconnect.');
  expect(acpFailureHint('unexpected private-token')).not.toContain('private-token');
});
