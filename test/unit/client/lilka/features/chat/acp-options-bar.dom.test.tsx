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
    {
      id: 'reasoning',
      category: 'thought_level',
      type: 'select',
      name: 'Reasoning',
      currentValue: 'high',
      options: [{ value: 'high', name: 'High' }],
    },
  ],
  modes: null,
  availableCommands: [],
}));

const updateConversation = mock(async () => ({}));
const updateAgent = mock(async () => ({}));

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      agentRouter: { queryAgentById: { invalidate: mock(async () => {}) } },
    }),
    agentRouter: {
      queryAgentById: { useQuery: () => ({ data: { acpOptions: {} } }) },
    },
  },
  trpcClient: {
    agentRouter: { updateAgent: { mutate: updateAgent } },
    conversationRouter: { updateConversation: { mutate: updateConversation } },
    acpRouter: {
      setWarmSessionConfigOption: { mutate: setWarmSessionConfigOption },
    },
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
      configOptions: [
        {
          id: 'model',
          type: 'select',
          name: 'Modelo',
          currentValue: 'qwen',
          options: [{ value: 'qwen', name: 'Qwen' }],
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
    // When ready, the ACP-native options (model config + mode) render inline; no "Configure agent" link.
    expect(container.querySelectorAll('select').length).toBe(2);
    expect(container.querySelector('a')).toBeNull();
    // In the ready state only the ACP option controls show — no loose status text.
    expect(container.textContent).not.toContain('Session ready');
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} warmStatus="error" discovery={{ ok: false, error: 'Authentication expired' } as any} />
        </MemoryRouter>,
      ),
    );
    const retry = container.querySelector('button[aria-label="Reconnect session"]') as HTMLButtonElement;
    expect(retry.getAttribute('title')).toContain('Authentication expired');
    await act(async () => retry.click());
    expect(refresh).toHaveBeenCalledTimes(1);

    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} warmStatus="warming" discovery={null} />
        </MemoryRouter>,
      ),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Warming up session');
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).not.toContain('Load options');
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

it('renders per-model parameter config options (effort/context/thinking) as first-class selectable controls', async () => {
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
    acpProvider: {
      id: 'provider-a',
      name: 'Cursor Agent',
      command: 'cursor-agent',
    },
    warmSessionId: 'warm-1',
    onDiscoveryUpdate: mock(),
    // Shape returned by Cursor when the client sends clientCapabilities._meta.parameterizedModelPicker:true —
    // model is a clean base id and each parameter is a first-class config option.
    discovery: {
      ok: true,
      modes: null,
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          type: 'select',
          currentValue: 'claude-fable-5-1',
          options: [
            { value: 'claude-fable-5-1', name: 'Claude Fable 5.1' },
            { value: 'claude-sonnet-5', name: 'Claude Sonnet 5' },
          ],
        },
        {
          id: 'effort',
          name: 'Effort',
          category: 'thought_level',
          type: 'select',
          currentValue: 'high',
          options: [
            { value: 'low', name: 'Low' },
            { value: 'medium', name: 'Medium' },
            { value: 'high', name: 'High' },
            { value: 'xhigh', name: 'Extra High' },
            { value: 'max', name: 'Max' },
          ],
        },
      ],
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

    // Model is a clean base id (no brackets), effort is its own selectable dropdown.
    const modelSelect = container.querySelector('select[aria-label="Model"]') as HTMLSelectElement;
    expect(modelSelect.value).toBe('claude-fable-5-1');
    const effort = container.querySelector('select[aria-label="Effort"]') as HTMLSelectElement;
    expect(effort).not.toBeNull();
    expect(effort.value).toBe('high');
    expect(Array.from(effort.options).map((option) => option.value)).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);

    // Selecting effort=medium applies it live as a normal config option (no bracket serialization).
    await act(async () => {
      effort.value = 'medium';
      effort.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(setWarmSessionConfigOption).toHaveBeenCalledTimes(1);
    expect(setWarmSessionConfigOption.mock.calls[0]?.[0]).toEqual({
      warmSessionId: 'warm-1',
      optionId: 'effort',
      value: 'medium',
      kind: 'config',
    });
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('replaces the parameter controls when the selected model changes (model-specific options)', async () => {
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
  // Switching model to Composer 2.5 returns ONLY the `fast` param (no effort/context/thinking).
  setWarmSessionConfigOption.mockImplementationOnce(async () => ({
    ok: true,
    error: null,
    warmSessionId: 'warm-1',
    status: 'ready',
    configOptions: [
      {
        id: 'mode',
        category: 'mode',
        type: 'select',
        name: 'Mode',
        currentValue: 'agent',
        options: [{ value: 'agent', name: 'Agent' }],
      },
      {
        id: 'model',
        category: 'model',
        type: 'select',
        name: 'Model',
        currentValue: 'composer-2.5',
        options: [
          { value: 'claude-fable-5-1', name: 'Claude Fable 5.1' },
          { value: 'composer-2.5', name: 'Composer 2.5' },
        ],
      },
      {
        id: 'fast',
        category: 'model_config',
        type: 'boolean',
        name: 'Fast',
        currentValue: true,
      },
    ],
    modes: null,
    availableCommands: [],
  }));

  const claudeDiscovery = {
    ok: true,
    modes: null,
    configOptions: [
      {
        id: 'mode',
        name: 'Mode',
        category: 'mode',
        type: 'select',
        currentValue: 'agent',
        options: [{ value: 'agent', name: 'Agent' }],
      },
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: 'claude-fable-5-1',
        options: [
          { value: 'claude-fable-5-1', name: 'Claude Fable 5.1' },
          { value: 'composer-2.5', name: 'Composer 2.5' },
        ],
      },
      {
        id: 'effort',
        name: 'Effort',
        category: 'thought_level',
        type: 'select',
        currentValue: 'high',
        options: [
          { value: 'high', name: 'High' },
          { value: 'medium', name: 'Medium' },
        ],
      },
    ],
  };

  // The parent (ChatPage) owns discovery; simulate it here so patchDiscovery re-renders the bar.
  let discovery: any = claudeDiscovery;
  const renderBar = () =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar
            agentId="agent-a"
            projectId="project-a"
            acpProvider={{ id: 'p', name: 'Cursor', command: 'cursor-agent' } as any}
            warmSessionId="warm-1"
            discovery={discovery}
            warmStatus="ready"
            onRefresh={() => {}}
            onDiscoveryUpdate={(next: any) => {
              discovery = next;
            }}
          />
        </MemoryRouter>,
      ),
    );

  try {
    await renderBar();
    // Claude model shows an effort selector.
    expect(container.querySelector('select[aria-label="Effort"]')).not.toBeNull();

    // Switch model to Composer 2.5.
    const modelSelect = container.querySelector('select[aria-label="Model"]') as HTMLSelectElement;
    await act(async () => {
      modelSelect.value = 'composer-2.5';
      modelSelect.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    // The parent received Composer's option set; re-render with it (as ChatPage would).
    await renderBar();

    // Effort must be gone; Composer's `fast` toggle must be present.
    expect(container.querySelector('select[aria-label="Effort"]')).toBeNull();
    expect(container.querySelector('input[type="checkbox"][aria-label="Fast"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('keeps the user selection visible immediately while the config change is in flight (no snap-back)', async () => {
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

  // A mutation that never resolves during the test — the optimistic value must still stick.
  let resolveMutation: ((v: unknown) => void) | null = null;
  const deferred = mock(
    () =>
      new Promise((resolve) => {
        resolveMutation = resolve;
      }),
  );
  setWarmSessionConfigOption.mockImplementationOnce(deferred as any);

  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar
            agentId="agent-a"
            projectId="project-a"
            acpProvider={{ id: 'p', name: 'Cursor', command: 'cursor-agent' } as any}
            warmSessionId="warm-1"
            discovery={
              {
                ok: true,
                modes: null,
                configOptions: [
                  {
                    id: 'effort',
                    name: 'Effort',
                    category: 'thought_level',
                    type: 'select',
                    currentValue: 'high',
                    options: [
                      { value: 'low', name: 'Low' },
                      { value: 'medium', name: 'Medium' },
                      { value: 'high', name: 'High' },
                    ],
                  },
                ],
              } as any
            }
            warmStatus="ready"
            onRefresh={() => {}}
            onDiscoveryUpdate={() => {}}
          />
        </MemoryRouter>,
      ),
    );

    const effort = container.querySelector('select[aria-label="Effort"]') as HTMLSelectElement;
    expect(effort.value).toBe('high');

    // Change to medium; the mutation is still pending (unresolved).
    await act(async () => {
      effort.value = 'medium';
      effort.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Even though discovery still says currentValue='high' and the request hasn't resolved,
    // the control must show the user's choice.
    const effortAfter = container.querySelector('select[aria-label="Effort"]') as HTMLSelectElement;
    expect(effortAfter.value).toBe('medium');
    expect(setWarmSessionConfigOption).toHaveBeenCalledTimes(1);

    // Let the deferred mutation resolve to avoid dangling handles.
    resolveMutation?.({
      ok: true,
      error: null,
      warmSessionId: 'warm-1',
      status: 'ready',
      configOptions: [],
      modes: null,
      availableCommands: [],
    });
    await act(async () => {
      await Promise.resolve();
    });
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('shows options disabled (not selectable) while the session is busy, keeping current values', async () => {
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
    conversationId: 'conv-a',
    projectId: 'project-a',
    acpProvider: { id: 'p', name: 'Cursor', command: 'cursor-agent' },
    warmSessionId: 'warm-1',
    onDiscoveryUpdate: () => {},
    discovery: {
      ok: true,
      modes: null,
      configOptions: [
        {
          id: 'effort',
          name: 'Effort',
          category: 'thought_level',
          type: 'select',
          currentValue: 'high',
          options: [
            { value: 'high', name: 'High' },
            { value: 'medium', name: 'Medium' },
          ],
        },
      ],
    },
    warmStatus: 'busy',
    onRefresh: () => {},
  } as any;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} />
        </MemoryRouter>,
      ),
    );
    const effort = container.querySelector('select[aria-label="Effort"]') as HTMLSelectElement;
    // Visible with its current value, but disabled.
    expect(effort).not.toBeNull();
    expect(effort.value).toBe('high');
    expect(effort.disabled).toBe(true);
    // Attempting to change it does nothing (no mutation).
    await act(async () => {
      effort.value = 'medium';
      effort.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(setWarmSessionConfigOption).toHaveBeenCalledTimes(0);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('persists selections per conversation (updateConversation), not on the shared agent', async () => {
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
  updateConversation.mockClear();
  updateAgent.mockClear();
  setWarmSessionConfigOption.mockImplementationOnce(async () => ({
    ok: true,
    error: null,
    warmSessionId: 'warm-1',
    status: 'ready',
    configOptions: [
      {
        id: 'model',
        category: 'model',
        type: 'select',
        name: 'Model',
        currentValue: 'composer-2.5',
        options: [
          { value: 'claude-fable-5-1', name: 'Fable' },
          { value: 'composer-2.5', name: 'Composer' },
        ],
      },
      {
        id: 'fast',
        category: 'model_config',
        type: 'boolean',
        name: 'Fast',
        currentValue: true,
      },
    ],
    modes: null,
    availableCommands: [],
  }));
  const props = {
    agentId: 'agent-a',
    conversationId: 'conv-b',
    projectId: 'project-a',
    acpProvider: { id: 'p', name: 'Cursor', command: 'cursor-agent' },
    warmSessionId: 'warm-1',
    onDiscoveryUpdate: () => {},
    discovery: {
      ok: true,
      modes: null,
      configOptions: [
        {
          id: 'model',
          name: 'Model',
          category: 'model',
          type: 'select',
          currentValue: 'claude-fable-5-1',
          options: [
            { value: 'claude-fable-5-1', name: 'Fable' },
            { value: 'composer-2.5', name: 'Composer' },
          ],
        },
      ],
    },
    warmStatus: 'ready',
    onRefresh: () => {},
  } as any;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} />
        </MemoryRouter>,
      ),
    );
    const modelSelect = container.querySelector('select[aria-label="Model"]') as HTMLSelectElement;
    await act(async () => {
      modelSelect.value = 'composer-2.5';
      modelSelect.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Persisted to the conversation, not the shared agent.
    expect(updateConversation).toHaveBeenCalledTimes(2);
    expect(updateConversation.mock.calls).toContainEqual([{ id: 'conv-b', acpOptions: { model: 'composer-2.5', fast: true } }]);
    expect(updateConversation.mock.calls).toContainEqual([
      {
        id: 'conv-b',
        appendTransition: {
          kind: 'model-change',
          from: 'Fable',
          to: 'Composer',
        },
      },
    ]);
    expect(updateAgent).toHaveBeenCalledTimes(0);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('shows a rejected ACP option without persisting it or losing available controls', async () => {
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
  updateConversation.mockClear();
  updateAgent.mockClear();
  setWarmSessionConfigOption.mockImplementationOnce(
    async () => ({ ok: false, error: 'Session busy', configOptions: [], modes: null, availableCommands: [] }) as any,
  );
  const props = {
    agentId: 'agent-a',
    conversationId: 'chat-a',
    acpProvider: { id: 'provider', name: 'ACP', command: 'acp' },
    warmSessionId: 'warm-1',
    warmStatus: 'ready',
    onRefresh: mock(),
    discovery: {
      ok: true,
      configOptions: [
        {
          id: 'model',
          type: 'select',
          name: 'Model',
          currentValue: 'old',
          options: [
            { value: 'old', name: 'Old' },
            { value: 'new', name: 'New' },
          ],
        },
      ],
      modes: null,
      availableCommands: [],
    },
  } as any;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...props} />
        </MemoryRouter>,
      ),
    );
    const select = container.querySelector('select')!;
    await act(async () => {
      select.value = 'new';
      select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('Session busy');
    expect(select.value).toBe('old');
    expect(select.disabled).toBe(false);
    expect(updateConversation).not.toHaveBeenCalled();
    expect(updateAgent).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('ignores a previous agent config result after the conversation switches ACP backend', async () => {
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
  let resolveOld!: (value: any) => void;
  setWarmSessionConfigOption.mockClear();
  updateConversation.mockClear();
  setWarmSessionConfigOption.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
  );
  const onDiscoveryUpdate = mock();
  const oldProps = {
    agentId: 'cursor-agent',
    conversationId: 'conversation',
    warmSessionId: 'warm-cursor',
    warmStatus: 'ready',
    onRefresh: mock(),
    onDiscoveryUpdate,
    discovery: {
      ok: true,
      configOptions: [
        {
          id: 'model',
          type: 'select',
          name: 'Modelo',
          currentValue: 'qwen',
          options: [
            { value: 'qwen', name: 'Qwen' },
            { value: 'composer-2.5', name: 'Composer' },
          ],
        },
      ],
      modes: null,
      availableCommands: [],
    },
  } as any;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...oldProps} />
        </MemoryRouter>,
      ),
    );
    const select = container.querySelector('select') as HTMLSelectElement;
    await act(async () => {
      select.value = 'composer-2.5';
      select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(setWarmSessionConfigOption).toHaveBeenCalledTimes(1);
    const newProps = {
      ...oldProps,
      agentId: 'opencode-agent',
      warmSessionId: 'warm-opencode',
      discovery: {
        ...oldProps.discovery,
        configOptions: [{ ...oldProps.discovery.configOptions[0], currentValue: 'qwen', options: [{ value: 'qwen', name: 'Qwen' }] }],
      },
    };
    await act(async () =>
      root.render(
        <MemoryRouter>
          <AcpOptionsBar {...newProps} />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      resolveOld({ ok: true, configOptions: [{ ...oldProps.discovery.configOptions[0], currentValue: 'composer-2.5' }], modes: null, availableCommands: [] }),
    );
    expect(updateConversation).not.toHaveBeenCalled();
    expect(onDiscoveryUpdate).not.toHaveBeenCalled();
    expect((container.querySelector('select') as HTMLSelectElement).value).toBe('qwen');
    expect((container.querySelector('select') as HTMLSelectElement).disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('reports a live option saved only in session and retries persistence without repeating live apply', async () => {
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
  updateConversation.mockClear();
  updateConversation.mockRejectedValueOnce(new Error('fixture persistence unavailable'));
  const discovery = {
    ok: true,
    configOptions: [
      {
        id: 'model',
        type: 'select',
        name: 'Modelo',
        currentValue: 'qwen',
        options: [
          { value: 'qwen', name: 'Qwen' },
          { value: 'fable', name: 'Fable' },
        ],
      },
    ],
    modes: null,
    availableCommands: [],
  };
  try {
    await act(async () =>
      root.render(
        <AcpOptionsBar
          {...({ agentId: 'agent', conversationId: 'conversation', warmSessionId: 'warm', discovery, warmStatus: 'ready', onRefresh: mock() } as any)}
        />,
      ),
    );
    await act(async () => {
      const select = container.querySelector('select')!;
      select.value = 'fable';
      select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('applied to the session but not saved');
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Save again');
    expect(retry).toBeDefined();
    await act(async () => retry!.click());
    expect(updateConversation.mock.calls.filter(([payload]) => 'acpOptions' in payload)).toHaveLength(2);
    expect(setWarmSessionConfigOption).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).not.toContain('Save again');
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});

it('persists draft ACP selections via onPersistOptions without calling updateConversation or updateAgent', async () => {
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
  updateConversation.mockClear();
  updateAgent.mockClear();
  const onPersistOptions = mock();
  const discovery = {
    ok: true,
    configOptions: [
      {
        id: 'model',
        type: 'select',
        name: 'Modelo',
        currentValue: 'qwen',
        options: [
          { value: 'qwen', name: 'Qwen' },
          { value: 'fable', name: 'Claude Fable 5.1' },
        ],
      },
    ],
    modes: null,
    availableCommands: [],
  };
  try {
    await act(async () =>
      root.render(
        <AcpOptionsBar
          {...({
            agentId: 'agent',
            conversationId: null,
            warmSessionId: 'warm-1',
            discovery,
            warmStatus: 'ready',
            onRefresh: mock(),
            onPersistOptions,
          } as any)}
        />,
      ),
    );
    await act(async () => {
      const select = container.querySelector('select')!;
      select.value = 'fable';
      select.dispatchEvent(new browser.Event('change', { bubbles: true }));
    });
    expect(onPersistOptions).toHaveBeenCalledTimes(1);
    expect(onPersistOptions).toHaveBeenCalledWith({ model: 'fable', reasoning: 'high' });
    expect(updateConversation).not.toHaveBeenCalled();
    expect(updateAgent).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
