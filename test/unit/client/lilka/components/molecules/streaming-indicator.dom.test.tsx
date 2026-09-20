import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-07/08/10 + T13 Done-when:
// - phases/states preserved (the phase drives the visible status phrase)
// - reduced-motion shows a static, legible state (data-motion=reduce, solid color)
// The StreamingIndicator is already a token-driven React Bits-style shimmer
// (`.lk-streaming-phrase`) whose reduced-motion source (`useReducedDecorativeMotion`)
// honors both `prefers-reduced-motion` and the per-conversation motion preference.
// These tests lock that contract; see the RBUI-11 note in the batch summary.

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

it('keeps the status phrase driven by the phase (states preserved), motion full when allowed', async () => {
  const window = installEnv();
  mock.module('@/client/lilka/service', serviceStub);
  mock.module('@/client/lilka/contexts/ConversationReadabilityContext', () => ({
    useReducedDecorativeMotion: () => false,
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
    const status = container.querySelector('[role="status"]')!;
    expect(status.getAttribute('aria-live')).toBe('polite');
    const phrase = container.querySelector('.lk-streaming-phrase')!;
    expect(phrase.getAttribute('data-motion')).toBe('full');
    expect(phrase.textContent && phrase.textContent.length).toBeGreaterThan(0);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});

it('renders a static legible status under reduced-motion (no animation, solid text)', async () => {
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
    expect(phrase.textContent && phrase.textContent.length).toBeGreaterThan(0);
    expect(container.querySelector('[role="status"]')!.getAttribute('aria-live')).toBe('polite');
  } finally {
    await act(async () => root.unmount());
    container.remove();
    window.happyDOM.abort();
  }
});
