import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';


it('edits a draft without previews, requires apply, and restores or discards only the draft', async () => {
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
    expect(host.querySelector('[aria-label="Conversation readability preview"]')).toBeNull();
    expect(host.querySelector('canvas,[data-background-renderer]')).toBeNull();
    expect(localStorage.length).toBe(0);
    await act(async () => button('Apply preferences').click());
    expect(active!.preference.fontSize).toBe(18);
    await act(async () => button('Restore defaults').click());
    expect(active!.preference.fontSize).toBe(18);
    expect(font.value).toBe('13.5');
    await act(async () => button('Discard changes').click());
    expect(font.value).toBe('18');
    await act(async () => button('Restore defaults').click());
    await act(async () => button('Apply preferences').click());
    expect(active!.preference.fontSize).toBe(13.5);
    expect(host.textContent).not.toContain('Example error:');
  } finally {
    await act(async () => root.unmount());
    await window.happyDOM.close();
  }
});
