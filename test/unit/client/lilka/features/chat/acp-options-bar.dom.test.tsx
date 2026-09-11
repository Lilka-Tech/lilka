import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ agentRouter: { queryAgentById: { invalidate: mock(async () => {}) } } }),
    agentRouter: { queryAgentById: { useQuery: () => ({ data: { acpOptions: {} } }) } },
  },
  trpcClient: { agentRouter: { updateAgent: { mutate: mock(async () => ({})) } } },
}));
const { AcpOptionsBar } = await import('@/client/lilka/features/chat/components/AcpOptionsBar');
it('renders ACP model and mode selectors inline in chat when the session is ready', async () => {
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
    // When ready, the ACP-native options (model config + mode) render inline; no "Configure agent" link.
    expect(container.querySelectorAll('select').length).toBe(2);
    expect(container.querySelector('a')).toBeNull();
    // In the ready state only the ACP option controls show — no loose status text.
    expect(container.textContent).not.toContain('Session ready');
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

    // While warming, show an animated dots loader (with an accessible label) instead of raw text.
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} warmStatus="warming" discovery={null} />
        </MemoryRouter>,
      ),
    );
    expect(container.textContent).not.toContain('Warming up session');
    const loader = container.querySelector('.lk-acp-warming-dots');
    expect(loader).not.toBeNull();
    expect(loader?.getAttribute('aria-label')).toBe('Warming up session…');
    expect(loader?.querySelectorAll('span').length).toBe(3);
    // The provider name still prefixes the loader.
    expect(container.textContent).toContain('ACP QA');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
