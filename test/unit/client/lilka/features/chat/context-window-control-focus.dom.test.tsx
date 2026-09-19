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

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      conversationRouter: { queryConversationById: { invalidate: mock(async () => {}) } },
      userSettingsRouter: { queryUserSettings: { invalidate: mock(async () => {}) } },
    }),
    userSettingsRouter: {
      queryUserSettings: { useQuery: () => ({ data: { id: 'settings-1', contextWindowCapTokens: null } }) },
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
