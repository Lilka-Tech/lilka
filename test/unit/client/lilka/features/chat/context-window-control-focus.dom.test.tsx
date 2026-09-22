import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  HTMLTextAreaElement: browser.HTMLTextAreaElement,
  HTMLButtonElement: browser.HTMLButtonElement,
  HTMLInputElement: browser.HTMLInputElement,
  Node: browser.Node,
  Event: browser.Event,
  MouseEvent: browser.MouseEvent,
  PointerEvent: browser.MouseEvent,
  navigator: browser.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
});

const compactMutate = mock(async () => ({}));
let settingsCap: number | null = null;

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      conversationRouter: { queryConversationById: { invalidate: mock(async () => {}) } },
      userSettingsRouter: { queryUserSettings: { invalidate: mock(async () => {}) } },
    }),
    userSettingsRouter: {
      queryUserSettings: { useQuery: () => ({ data: { id: 'settings-1', contextWindowCapTokens: settingsCap } }) },
      updateUserSettings: { useMutation: () => ({ mutateAsync: mock(async () => {}), isPending: false }) },
    },
    messageRouter: {
      compactConversationContextNow: {
        useMutation: () => ({ mutateAsync: compactMutate, isPending: false, error: null }),
      },
    },
  },
}));

const { createRoot } = await import('react-dom/client');
const { ContextWindowControl } = await import('@/client/lilka/features/chat/components/ContextWindowControl/ContextWindowControl');

const usage = { inputTokens: 1000, contextWindow: 100_000, effectiveContextWindow: 100_000 };

function mount() {
  const container = browser.document.createElement('div');
  browser.document.body.appendChild(container);
  return { container, root: createRoot(container as unknown as Element) };
}

async function openPopover(container: HTMLDivElement) {
  const openButton = container.querySelector('button[aria-expanded]') as HTMLButtonElement;
  await act(async () => {
    openButton.click();
  });
}

it('hides the focus textarea until the disclosure is expanded, then sends the focus instruction', async () => {
  compactMutate.mockClear();
  const { container, root } = mount();

  await act(async () => {
    root.render(<ContextWindowControl conversationId="conversation-1" usage={usage} />);
  });

  await openPopover(container);

  // Focus textarea is hidden until the disclosure is expanded.
  expect(container.querySelector('textarea')).toBeNull();

  const toggle = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('Focus this compaction')) as HTMLButtonElement;
  expect(toggle).toBeDefined();
  await act(async () => {
    toggle.click();
  });

  const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
  expect(textarea).not.toBeNull();
  expect(container.textContent).toContain(
    'Focus applies to model-generated summaries. Deterministic checkpoints preserve history without applying this instruction.',
  );

  await act(async () => {
    Object.getOwnPropertyDescriptor(browser.HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, 'foque na fase de testes de smoke');
    textarea.dispatchEvent(new browser.Event('input', { bubbles: true }));
  });

  const compressButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Compress now') as HTMLButtonElement;
  await act(async () => {
    compressButton.click();
  });

  expect(compactMutate).toHaveBeenCalledTimes(1);
  expect(compactMutate).toHaveBeenCalledWith({ conversationId: 'conversation-1', focusInstruction: 'foque na fase de testes de smoke' });
  await act(async () => root.unmount());
});

it('omits the focus instruction when no focus text is provided', async () => {
  compactMutate.mockClear();
  const { container, root } = mount();

  await act(async () => {
    root.render(<ContextWindowControl conversationId="conversation-1" usage={usage} />);
  });

  await openPopover(container);

  const compressButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Compress now') as HTMLButtonElement;
  await act(async () => {
    compressButton.click();
  });

  expect(compactMutate).toHaveBeenCalledTimes(1);
  expect(compactMutate).toHaveBeenCalledWith({ conversationId: 'conversation-1' });
  await act(async () => root.unmount());
});

it('never presents a global cap as a model context window', async () => {
  settingsCap = 262_111;
  const { container, root } = mount();

  await act(async () => {
    root.render(<ContextWindowControl conversationId="conversation-1" />);
  });

  expect(container.querySelector('button[aria-expanded]')).toBeNull();
  await act(async () => root.unmount());
  settingsCap = null;
});

it('shows the declared 32k window and applies a larger global cap only as a ceiling', async () => {
  settingsCap = 262_111;
  const { container, root } = mount();

  await act(async () => {
    root.render(<ContextWindowControl conversationId="conversation-1" fallbackContextWindow={32_768} />);
  });
  await openPopover(container);

  expect(container.textContent).toContain('0 / 33k');
  expect(container.textContent).toContain('Compact at 23k');
  expect(container.textContent).not.toContain('262k');
  await act(async () => root.unmount());
  settingsCap = null;
});
