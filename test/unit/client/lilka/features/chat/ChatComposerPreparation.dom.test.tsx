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

it('keeps the draft editable while preparation blocks Enter and send, then submits the existing text when ready', async () => {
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
  try {
    await act(async () => root.render(<ChatComposer value="draft written before agent arrives" onSend={send} sendDisabled />));
    const input = container.querySelector('textarea')!;
    const sendButton = () => [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === uiText('chat.send.a91a95'))!;
    expect(input.disabled).toBe(false);
    expect(sendButton().disabled).toBe(true);
    await act(async () => input.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event));
    expect(send).not.toHaveBeenCalled();
    expect(input.value).toBe('draft written before agent arrives');
    await act(async () => root.render(<ChatComposer value="draft written before agent arrives" onSend={send} sendDisabled={false} />));
    expect(sendButton().disabled).toBe(false);
    await act(async () => sendButton().click());
    expect(send).toHaveBeenCalledWith('draft written before agent arrives', [], undefined);
    await act(async () =>
      root.render(<ChatComposer value="" onSend={send} generating queuedMessages={[{ id: 'queued-1', userPrompt: 'next real message' }]} />),
    );
    expect([...container.querySelectorAll('[role="status"]')].some((node) => node.textContent === uiText('chat.progress.queued', { count: 1 }))).toBe(true);
    await act(async () => root.render(<ChatComposer value="" onSend={send} queuedMessages={[]} />));
    expect(container.textContent).not.toContain(uiText('chat.progress.queued', { count: 1 }));
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
