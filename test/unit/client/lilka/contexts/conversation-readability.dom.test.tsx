import { expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

it('keeps draft preview isolated, restores personal settings after remount, and follows live system motion unless overridden', async () => {
  const window = new Window();
  const listeners = new Set<() => void>();
  const media = {
    matches: false,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  Object.defineProperty(window, 'matchMedia', { value: () => media });
  Object.assign(globalThis, {
    window,
    document: window.document,
    localStorage: window.localStorage,
    navigator: window.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const {
    ConversationReadabilityProvider,
    ConversationReadabilityPreview,
    useConversationReadability,
    useReducedDecorativeMotion,
    normalizeConversationReadability,
    DEFAULT_CONVERSATION_READABILITY,
  } = await import('@/client/lilka/contexts/ConversationReadabilityContext');
  let active: ReturnType<typeof useConversationReadability>;
  let preview: ReturnType<typeof useConversationReadability>;
  let reduced = false;
  function Probe({ draft = false }: { draft?: boolean }) {
    const value = useConversationReadability();
    const motion = useReducedDecorativeMotion();
    if (draft) preview = value;
    else {
      active = value;
      reduced = motion;
    }
    return <span>{value.preference.fontSize}</span>;
  }
  const host = document.createElement('div');
  document.body.append(host);
  let root = createRoot(host);
  const render = (principal: string) =>
    act(async () =>
      root.render(
        <ConversationReadabilityProvider principal={principal}>
          <Probe />
          <ConversationReadabilityPreview preference={{ fontSize: 18, density: 'compact', motion: 'off' }}>
            <Probe draft />
          </ConversationReadabilityPreview>
        </ConversationReadabilityProvider>,
      ),
    );
  try {
    expect(normalizeConversationReadability({ fontSize: 999, density: 'invalid', motion: 'invalid' })).toEqual(DEFAULT_CONVERSATION_READABILITY);
    await render('A');
    expect(active!.preference.fontSize).toBe(13.5);
    expect(preview!.preference.fontSize).toBe(18);
    await act(async () => preview!.apply({ fontSize: 16, density: 'compact', motion: 'full' }));
    expect(active!.preference.fontSize).toBe(13.5);
    expect(localStorage.length).toBe(0);
    await act(async () => {
      media.matches = true;
      listeners.forEach((listener) => {
        listener();
      });
    });
    expect(reduced).toBe(true);
    await act(async () => active!.apply({ fontSize: 18, density: 'compact', motion: 'full' }));
    expect(reduced).toBe(false);
    await render('B');
    expect(active!.preference).toEqual(DEFAULT_CONVERSATION_READABILITY);
    expect(reduced).toBe(true);
    await render('A');
    expect(active!.preference.fontSize).toBe(18);
    expect(active!.preference.motion).toBe('full');
    await act(async () => root.unmount());
    root = createRoot(host);
    await render('A');
    expect(active!.preference.density).toBe('compact');
    await act(async () => active!.apply({ ...active!.preference, motion: 'reduce' }));
    expect(reduced).toBe(true);
    await act(async () => {
      media.matches = false;
      listeners.forEach((listener) => {
        listener();
      });
    });
    expect(reduced).toBe(true);
    await act(async () => active!.apply(DEFAULT_CONVERSATION_READABILITY));
    expect(active!.preference).toEqual(DEFAULT_CONVERSATION_READABILITY);
    expect(reduced).toBe(false);
    expect([...Array(localStorage.length)].map((_, i) => localStorage.key(i))).toEqual(['lilka:conversation-readability:A']);
  } finally {
    await act(async () => root.unmount());
    expect(listeners.size).toBe(0);
    await window.happyDOM.close();
  }
});
