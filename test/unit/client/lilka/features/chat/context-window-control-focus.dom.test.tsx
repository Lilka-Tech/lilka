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
const updateMutate = mock(async () => ({}));
let settingsCap: number | null = null;

mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      conversationRouter: { queryConversationById: { invalidate: mock(async () => {}) } },
      userSettingsRouter: { queryUserSettings: { invalidate: mock(async () => {}) } },
    }),
    userSettingsRouter: {
      queryUserSettings: { useQuery: () => ({ data: { id: 'settings-1', contextWindowCapTokens: settingsCap } }) },
      updateUserSettings: { useMutation: () => ({ mutateAsync: updateMutate, isPending: false }) },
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

  const toggle = Array.from(container.querySelectorAll('button')).find(
    (button) => button.getAttribute('aria-label') === 'Focus this compaction',
  ) as HTMLButtonElement;
  expect(toggle).toBeDefined();
  await act(async () => {
    toggle.click();
  });

  const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
  expect(textarea).not.toBeNull();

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

it('keeps compression and the configured Hook accessible without inventing an ACP context window', async () => {
  settingsCap = 262_111;
  const { container, root } = mount();

  await act(async () => {
    root.render(<ContextWindowControl conversationId="conversation-1" />);
  });

  expect(container.querySelector('button[aria-expanded]')).not.toBeNull();
  await openPopover(container);
  expect(container.textContent).toContain('— / —');
  expect(container.textContent).toContain('Compress now');
  expect(container.textContent).not.toContain('Controlled by Hooks');
  expect(container.textContent).not.toContain('70% of this limit');
  expect(container.textContent).toContain('Compact at 183k');
  expect(container.querySelector('input[type=number]')).toBeNull();
  expect(container.querySelector('input[type=range]')).not.toBeNull();
  expect(container.querySelector('a')).toBeNull();
  expect(container.querySelector('button[aria-expanded]')?.getAttribute('aria-label')).toBe('Context window');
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

  expect(container.textContent).toContain('— / 33k');
  expect(container.textContent).toContain('Compact at 23k');
  expect(container.textContent).not.toContain('262k');
  await act(async () => root.unmount());
  settingsCap = null;
});

it('saves the compression point from the slider even when the provider window is unknown', async () => {
  updateMutate.mockClear();
  const { container, root } = mount();
  await act(async () => root.render(<ContextWindowControl conversationId="conversation-1" projectId="project-1" />));
  await openPopover(container);
  const input = container.querySelector('input[type=range]') as HTMLInputElement;
  await act(async () => {
    input.value = '700';
    input.dispatchEvent(new browser.MouseEvent('pointerup', { bubbles: true }));
  });
  expect(updateMutate).toHaveBeenCalledWith({ id: 'settings-1', contextWindowCapTokens: 1000 });
  await act(async () => root.unmount());
});

it('marks retained-history estimates without inventing provider capacity', async () => {
  const { container, root } = mount();
  await act(async () => root.render(<ContextWindowControl conversationId="conversation-1" usage={{ inputTokens: 2400, estimated: true }} />));
  await openPopover(container);
  expect(container.textContent).toContain('≈ 2k / —');
  await act(async () => root.unmount());
});

it('renders in draft mode before the first message with ≈ 0 usage, active threshold slider, disabled Compress now, and no hook inspection', async () => {
  compactMutate.mockClear();
  updateMutate.mockClear();
  const { container, root } = mount();
  await act(async () => root.render(<ContextWindowControl conversationId={null} projectId="project-1" usage={null} fallbackContextWindow={128_000} />));

  const trigger = container.querySelector('button[aria-expanded]') as HTMLButtonElement;
  expect(trigger).not.toBeNull();
  expect(trigger.getAttribute('aria-label')).toBe('Context window: 0% used');

  await openPopover(container);
  expect(container.textContent).toContain('≈ 0 / 128k');
  expect(container.textContent).toContain('Compact at 90k');

  const compressButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Compress now') as HTMLButtonElement;
  expect(compressButton).toBeDefined();
  expect(compressButton.disabled).toBe(true);
  await act(async () => {
    compressButton.click();
  });
  expect(compactMutate).not.toHaveBeenCalled();

  // Hook inspection requires a persisted conversation and is omitted in draft mode.
  expect(container.querySelector('details')).toBeNull();

  // Threshold slider and focus disclosure remain usable before the first message.
  const slider = container.querySelector('input[type=range]') as HTMLInputElement;
  expect(slider.disabled).toBe(false);
  await act(async () => {
    slider.value = '7000';
    slider.dispatchEvent(new browser.MouseEvent('pointerup', { bubbles: true }));
  });
  expect(updateMutate).toHaveBeenCalledWith({ id: 'settings-1', contextWindowCapTokens: 10_000 });

  const toggle = Array.from(container.querySelectorAll('button')).find(
    (button) => button.getAttribute('aria-label') === 'Focus this compaction',
  ) as HTMLButtonElement;
  await act(async () => toggle.click());
  expect(container.querySelector('textarea')).not.toBeNull();

  await act(async () => root.unmount());
});

it('uses opaque solid surface tokens for the context ring popover, ring dot, focus input, and compress button', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const rootDir = path.resolve(import.meta.dir, '../../../../../../src/client/lilka/features/chat/components/ContextWindowControl');
  const moduleCss = readFileSync(path.join(rootDir, 'ContextWindowControl.module.css'), 'utf8');
  const controlCss = readFileSync(path.join(rootDir, 'context-window-control.css'), 'utf8');

  expect(moduleCss).toContain('background: var(--lk-panel-solid);');
  expect(moduleCss).toContain('background: var(--lk-bg-2-solid);');
  expect(moduleCss).not.toContain('background: var(--lk-panel);');
  expect(moduleCss).not.toContain('background: var(--lk-bg-2);');
  expect(controlCss).toContain('background: var(--lk-bg-3-solid);');
  expect(controlCss).not.toContain('background: var(--lk-bg-3);');
});
