import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Capture the real timer before happy-dom overwrites globals, so async flushes
// in tests resolve deterministically instead of waiting on the DOM event loop.
const realSetTimeout = globalThis.setTimeout;
const flush = () => new Promise((resolve) => realSetTimeout(resolve, 0));
// StreamingIndicator debounces phase/tool changes (~650ms) so the status line does
// not thrash on every tool call. Wait past that window before asserting a change.
const settleStatusDebounce = () => new Promise((resolve) => realSetTimeout(resolve, 750));

function installEnv() {
  const window = new Window();
  Object.assign(globalThis, { window, document: window.document, navigator: window.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  return window;
}

const noopMutation = { mutateAsync: async () => ({ text: '' }) };

const serviceStub = () => ({
  trpc: {
    systemBehaviorRouter: {
      querySystemBehaviors: { useQuery: () => ({ data: [{ key: 'streaming-status', enabled: true, prompts: undefined }] }) },
      generateActivityMessage: { useMutation: () => noopMutation },
    },
  },
  apiTrpc: {},
  apiTrpcClient: {},
  trpcClient: {},
  setApiTokenGetter: () => {},
  TRPCProvider: ({ children }: { children: unknown }) => children,
});

it('renders a single animated status phrase per phase without timer or silence text', async () => {
  const window = installEnv();
  mock.module('@/client/lilka/service', serviceStub);
  const { createRoot } = await import('react-dom/client');
  const { StreamingIndicator } = await import('@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator');
  const { ConversationProgressContext } = await import('@/client/lilka/contexts/ConversationProgressContext');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const now = Date.now();
  try {
    await act(async () =>
      root.render(
        <ConversationProgressContext.Provider value={{ phase: 'waiting-provider', startedAt: new Date(now - 20000).toISOString() }}>
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      ),
    );
    const status = container.querySelector('[role="status"]')!;
    expect(status.getAttribute('aria-live')).toBe('polite');
    // The factual waiting phase bypasses decorative phrase rotation.
    expect(status.textContent).toBe('Waiting for model…');
    // The single line is both the visible phrase and the accessible status.
    expect(container.querySelector('.lk-streaming-phrase')).not.toBeNull();
    // No timer, silence, factual duplicate, or decorative prefix remain.
    expect(container.textContent).not.toContain('Running time');
    expect(container.textContent).not.toContain('Start time');
    expect(container.textContent).not.toContain('No new events');
    expect(container.textContent).not.toContain('still active');
    expect(container.textContent).not.toContain('Presentation phrase');
    expect(container.querySelector('[aria-live="off"]')).toBeNull();

    await act(async () =>
      root.render(
        <ConversationProgressContext.Provider value={{ phase: 'tool-calling', toolName: 'search_files', startedAt: new Date(now - 20000).toISOString() }}>
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      ),
    );
    await act(async () => settleStatusDebounce());
    expect(container.querySelector('[role="status"]')!.textContent).toContain('search_files');
    expect(container.textContent).not.toContain('Running time');

    await act(async () =>
      root.render(
        <ConversationProgressContext.Provider value={{ phase: 'generating', startedAt: new Date(now - 20000).toISOString() }}>
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      ),
    );
    await act(async () => settleStatusDebounce());
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Generating response…');

    await act(async () =>
      root.render(
        <ConversationProgressContext.Provider value={{ phase: 'finalizing', startedAt: new Date(now - 20000).toISOString() }}>
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      ),
    );
    await act(async () => settleStatusDebounce());
    // Persistence has its own truthful phase, not a claim of continued generation.
    expect(container.querySelector('[role="status"]')!.textContent).toBe('Saving response…');
    expect(container.textContent).not.toContain('Finalizing the execution record');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('keeps the phrase as a solid accessible status under reduced motion', async () => {
  const window = installEnv();
  mock.module('@/client/lilka/service', serviceStub);
  mock.module('@/client/lilka/contexts/ConversationReadabilityContext', () => ({
    useReducedDecorativeMotion: () => true,
  }));
  const { createRoot } = await import('react-dom/client');
  const { StreamingIndicator } = await import('@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator');
  const { ConversationProgressContext } = await import('@/client/lilka/contexts/ConversationProgressContext');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <ConversationProgressContext.Provider value={{ phase: 'generating', startedAt: new Date().toISOString() }}>
          <StreamingIndicator />
        </ConversationProgressContext.Provider>,
      ),
    );
    const phrase = container.querySelector('.lk-streaming-phrase')!;
    expect(phrase.getAttribute('data-motion')).toBe('reduce');
    expect(phrase.textContent).toBe('Generating response…');
    expect(container.querySelector('[role="status"]')!.getAttribute('aria-live')).toBe('polite');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('uses the deterministic status phrase after legacy Behavior generation is removed', async () => {
  const window = installEnv();
  mock.module('@/client/lilka/service', () => ({
    ...serviceStub(),
    trpc: {
      systemBehaviorRouter: {
        querySystemBehaviors: { useQuery: () => ({ data: [{ key: 'streaming-status', enabled: true, mode: 'agent', prompts: undefined }] }) },
        generateActivityMessage: { useMutation: () => ({ mutateAsync: async () => ({ text: 'Reviewing the repository layout' }) }) },
      },
    },
  }));
  mock.module('@/client/lilka/contexts/ConversationReadabilityContext', () => ({
    useReducedDecorativeMotion: () => false,
  }));
  const { createRoot } = await import('react-dom/client');
  const { StreamingIndicator } = await import('@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator');
  const { ConversationProgressContext } = await import('@/client/lilka/contexts/ConversationProgressContext');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  // Rendering happens outside act() on purpose (see below); silence the expected warning.
  const consoleError = console.error;
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && args[0].includes('was not wrapped in act')) return;
    consoleError(...(args as []));
  };
  try {
    // Render outside act: this component runs an async effect that also schedules
    // a long polling interval, which makes act() await indefinitely. We render
    // synchronously and poll the DOM with the real timer instead.
    root.render(
      <ConversationProgressContext.Provider value={{ phase: 'generating', runId: 'run-1', startedAt: new Date().toISOString() }}>
        <StreamingIndicator />
      </ConversationProgressContext.Provider>,
    );
    let text = '';
    for (let i = 0; i < 25; i++) {
      await flush();
      text = container.querySelector('[role="status"]')?.textContent ?? '';
      if (text.includes('Generating response…')) break;
    }
    expect(text).toBe('Generating response…');
    expect(text).not.toContain('Reviewing the repository layout');
  } finally {
    root.unmount();
    console.error = consoleError;
    container.remove();
    window.happyDOM.abort();
  }
});

it('shows submission and model preparation immediately without fabricated reasoning', async () => {
  const window = installEnv();
  mock.module('@/client/lilka/service', serviceStub);
  const { createRoot } = await import('react-dom/client');
  const { StreamingIndicator } = await import('@/client/lilka/components/molecules/StreamingIndicator/StreamingIndicator');
  const { ConversationProgressContext } = await import('@/client/lilka/contexts/ConversationProgressContext');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    for (const [phase, label] of [
      ['submitting', 'Sending…'],
      ['preparing', 'Preparing model…'],
      ['waiting-provider', 'Waiting for model…'],
    ] as const) {
      await act(async () =>
        root.render(
          <ConversationProgressContext.Provider value={{ phase }}>
            <StreamingIndicator />
          </ConversationProgressContext.Provider>,
        ),
      );
      expect(container.querySelector('[role="status"]')?.textContent).toBe(label);
      expect(container.textContent).not.toContain('Thinking');
      expect(container.textContent).not.toContain('Building');
    }
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
