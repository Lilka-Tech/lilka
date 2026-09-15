import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

mock.module('@/client/lilka/features/appearance/backgrounds/BackgroundCanvas', () => ({ BackgroundCanvas: () => null }));

it('previews without applying, requires explicit apply, and restores or discards only the draft', async () => {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    localStorage: window.localStorage,
    navigator: window.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ConversationReadabilityProvider, useConversationReadability } = await import('@/client/lilka/contexts/ConversationReadabilityContext');
  const { ConversationReadabilityManager } = await import('@/client/lilka/features/console/views/AppearanceView/ConversationReadabilityManager');
  let active: ReturnType<typeof useConversationReadability>;
  function Probe() {
    active = useConversationReadability();
    return null;
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const button = (text: string) => [...host.querySelectorAll('button')].find((element) => element.textContent === text)!;
  try {
    await act(async () =>
      root.render(
        <ConversationReadabilityProvider principal="QA">
          <Probe />
          <ConversationReadabilityManager />
        </ConversationReadabilityProvider>,
      ),
    );
    const font = host.querySelector('select')!;
    await act(async () => {
      font.value = '18';
      font.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
    expect(active!.preference.fontSize).toBe(13.5);
    expect(host.querySelector('[aria-label="Conversation readability preview"]')!.getAttribute('style')).toContain('--lk-chat-font-size: 18px');
    expect(localStorage.length).toBe(0);
    await act(async () => button('Apply preferences').click());
    expect(active!.preference.fontSize).toBe(18);
    await act(async () => button('Restore defaults in preview').click());
    expect(active!.preference.fontSize).toBe(18);
    expect(font.value).toBe('13.5');
    await act(async () => button('Discard preview').click());
    expect(font.value).toBe('18');
    await act(async () => button('Restore defaults in preview').click());
    await act(async () => button('Apply preferences').click());
    expect(active!.preference.fontSize).toBe(13.5);
    expect(host.textContent).toContain('Example error:');
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Show activity details"]')!.click());
    expect(host.textContent).toContain('file_read');
    const linkClick = new window.MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => {
      host.querySelector('a')!.dispatchEvent(linkClick);
    });
    expect(linkClick.defaultPrevented).toBe(true);
    await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Hide activity details"]')!.click());
    expect(host.querySelector('button[aria-label="Show activity details"]')?.getAttribute('aria-expanded')).toBe('false');
  } finally {
    await act(async () => root.unmount());
    await window.happyDOM.close();
  }
});
