import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

const setWarmSessionConfigOption = mock(async () => ({
  ok: true,
  error: null,
  warmSessionId: 'warm-1',
  status: 'ready',
  configOptions: [
    {
      id: 'model',
      category: 'model',
      type: 'select',
      name: 'Modelo',
      currentValue: 'fable',
      options: [
        { value: 'qwen', name: 'Qwen' },
        { value: 'fable', name: 'Claude Fable 5.1' },
      ],
    },
    { id: 'reasoning', category: 'thought_level', type: 'select', name: 'Reasoning', currentValue: 'high', options: [{ value: 'high', name: 'High' }] },
  ],
  modes: null,
  availableCommands: [],
}));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({ agentRouter: { queryAgentById: { invalidate: mock(async () => {}) } } }),
    agentRouter: { queryAgentById: { useQuery: () => ({ data: { acpOptions: {} } }) } },
  },
  trpcClient: {
    agentRouter: { updateAgent: { mutate: mock(async () => ({})) } },
    acpRouter: { setWarmSessionConfigOption: { mutate: setWarmSessionConfigOption } },
  },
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

it('applies a model change on the live session and updates options in place without re-warming', async () => {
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
  const onDiscoveryUpdate = mock();
  setWarmSessionConfigOption.mockClear();
  const props = {
    agentId: 'agent-a',
    projectId: 'project-a',
    acpProvider: { id: 'provider-a', name: 'ACP QA', command: 'qa' },
    warmSessionId: 'warm-1',
    onDiscoveryUpdate,
    discovery: {
      ok: true,
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Default' },
          { id: 'plan', name: 'Plan' },
        ],
      },
      configOptions: [
        {
          id: 'model',
          category: 'model',
          type: 'select',
          name: 'Modelo',
          currentValue: 'qwen',
          options: [
            { value: 'qwen', name: 'Qwen' },
            { value: 'fable', name: 'Claude Fable 5.1' },
          ],
        },
      ],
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

    const modelSelect = container.querySelector('select[aria-label="Modelo"]') as HTMLSelectElement;

    await act(async () => {
      modelSelect.value = 'fable';
      modelSelect.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // The change is applied on the LIVE session (no session tear-down / re-warm).
    expect(refresh).toHaveBeenCalledTimes(0);
    expect(setWarmSessionConfigOption).toHaveBeenCalledTimes(1);
    expect(setWarmSessionConfigOption.mock.calls[0]?.[0]).toEqual({
      warmSessionId: 'warm-1',
      optionId: 'model',
      value: 'fable',
      kind: 'config',
    });
    // The updated (model-specific) options returned by the agent are pushed back in place.
    expect(onDiscoveryUpdate).toHaveBeenCalledTimes(1);
    const patched = onDiscoveryUpdate.mock.calls[0]?.[0] as any;
    expect(patched.configOptions.some((option: any) => option.id === 'reasoning')).toBe(true);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('sends kind="mode" when changing the legacy modes selector', async () => {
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
  setWarmSessionConfigOption.mockClear();
  const props = {
    agentId: 'agent-a',
    projectId: 'project-a',
    acpProvider: { id: 'provider-a', name: 'ACP QA', command: 'qa' },
    warmSessionId: 'warm-1',
    onDiscoveryUpdate: mock(),
    discovery: {
      ok: true,
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Default' },
          { id: 'plan', name: 'Plan' },
        ],
      },
      configOptions: [],
    },
    warmStatus: 'ready',
    onRefresh: mock(),
  } as any;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} />
        </MemoryRouter>,
      ),
    );
    const modeSelect = container.querySelector('select[aria-label="ACP mode"]') as HTMLSelectElement;
    await act(async () => {
      modeSelect.value = 'plan';
      modeSelect.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(setWarmSessionConfigOption).toHaveBeenCalledTimes(1);
    expect(setWarmSessionConfigOption.mock.calls[0]?.[0]).toEqual({
      warmSessionId: 'warm-1',
      optionId: 'mode',
      value: 'plan',
      kind: 'mode',
    });
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
