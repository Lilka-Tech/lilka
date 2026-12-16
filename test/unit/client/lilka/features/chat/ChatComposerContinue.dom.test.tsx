import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

mock.module('@/client/lilka/service', () => ({
  trpcClient: {},
  trpc: {
    useUtils: () => ({ messageRouter: { queryExecutorReadiness: { fetch: async () => ({ status: 'configured' }) } } }),
    commandRouter: { queryCommands: { useQuery: () => ({ data: [] }) } },
  },
}));
mock.module('@/client/lilka/components/molecules/AttachmentPicker', () => ({ AttachmentPicker: () => null }));
mock.module('@/client/lilka/components/molecules/PromptAssist', () => ({
  usePromptAssist: () => ({ isOpen: false, options: [], apply: () => '' }),
  PromptAssistPanel: () => null,
}));
const { ChatComposer } = await import('@/client/lilka/features/chat/components/ChatComposer/ChatComposer');

import { t as uiText } from '@/client/lilka/i18n';

it('swaps Send for Play when empty and resumable, switches back to Send while typing, and calls onContinue on click only', async () => {
  const browser = new Window();
  for (const [key, value] of Object.entries({
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    HTMLTextAreaElement: browser.HTMLTextAreaElement,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const send = mock(async () => {});
  const onStop = mock(async () => {});
  const onContinue = mock(async () => {});
  const findButton = (label: string) => [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === label);

  try {
    await act(async () => root.render(<ChatComposer value="" onSend={send} onStop={onStop} canContinue onContinue={onContinue} />));
    const playButton = findButton(uiText('chat.continue.generation'));
    expect(playButton).toBeDefined();
    expect(playButton!.disabled).toBe(false);
    expect(findButton(uiText('chat.send.a91a95'))).toBeUndefined();

    // Pressing Enter on an empty textarea must NOT accidentally trigger Play
    const input = container.querySelector('textarea')!;
    await act(async () => input.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event));
    expect(onContinue).not.toHaveBeenCalled();

    // Clicking Play invokes onContinue without calling onSend
    await act(async () => playButton!.click());
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();

    // Typing switches the action button back to Send
    await act(async () => root.render(<ChatComposer value="new follow-up" onSend={send} onStop={onStop} canContinue onContinue={onContinue} />));
    expect(findButton(uiText('chat.continue.generation'))).toBeUndefined();
    const sendButton = findButton(uiText('chat.send.a91a95'));
    expect(sendButton).toBeDefined();
    expect(sendButton!.disabled).toBe(false);

    // Clearing the text restores Play
    await act(async () => root.render(<ChatComposer value="" onSend={send} onStop={onStop} canContinue onContinue={onContinue} />));
    expect(findButton(uiText('chat.continue.generation'))).toBeDefined();

    // While generating, Stop takes precedence over Play
    await act(async () => root.render(<ChatComposer value="" onSend={send} onStop={onStop} canContinue onContinue={onContinue} generating />));
    expect(findButton(uiText('chat.stop.generation.8390f7'))).toBeDefined();
    expect(findButton(uiText('chat.continue.generation'))).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
