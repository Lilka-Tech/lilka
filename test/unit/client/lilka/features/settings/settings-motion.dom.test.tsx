import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act } from 'react';

// Derived from spec RBUI-07/08/10 + T16 Done-when:
// - the settings control keeps its structure/aria and its persistence: toggling
//   the checkbox flips the persisted preference (context + localStorage), the
//   same behavior as before the reskin;
// - the control surface gains a micro-interaction when motion is allowed
//   (data-motion=control + entry reveal on the section) and drops it under
//   prefers-reduced-motion (data-motion=static, static section).

function installDom() {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return window;
}

function stubMatchMedia(matches: boolean) {
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  (window as unknown as { matchMedia: (q: string) => typeof mql }).matchMedia = () => mql;
}

afterEach(() => {
  const w = globalThis.window as unknown as { happyDOM?: { abort: () => void } };
  w.happyDOM?.abort();
});

async function render(node: ReactNode) {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('toggling the control persists the preference and applies the micro-interaction', async () => {
  installDom();
  stubMatchMedia(false);
  const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  const { ConversationPresentationSettings } = await import('@/client/lilka/features/settings/ConversationPresentationSettings');
  const view = await render(
    <ConversationPresentationProvider principal="settings-motion">
      <ConversationPresentationSettings />
    </ConversationPresentationProvider>,
  );
  // Flush the Reveal entry timer so its state settles inside act.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const label = view.container.querySelector('.lk-checkbox-label') as HTMLElement;
  expect(label.getAttribute('data-motion')).toBe('control');
  // entry motion present on the section wrapper
  expect(view.container.querySelector('section[data-motion="reveal"]')).not.toBeNull();
  const checkbox = view.container.querySelector('input[type="checkbox"]') as HTMLInputElement;
  expect(checkbox.checked).toBe(false);
  await act(async () => checkbox.click());
  expect(checkbox.checked).toBe(true);
  const persisted = JSON.parse(globalThis.localStorage.getItem('lilka:conversation-presentation:settings-motion') ?? '{}');
  expect(persisted.showMetrics).toBe(true);
  await view.unmount();
});

it('drops the micro-interaction under reduced-motion while persistence still works', async () => {
  installDom();
  stubMatchMedia(true);
  const { ConversationPresentationProvider } = await import('@/client/lilka/contexts/ConversationPresentationContext');
  const { ConversationPresentationSettings } = await import('@/client/lilka/features/settings/ConversationPresentationSettings');
  const view = await render(
    <ConversationPresentationProvider principal="settings-motion-rm">
      <ConversationPresentationSettings />
    </ConversationPresentationProvider>,
  );
  const label = view.container.querySelector('.lk-checkbox-label') as HTMLElement;
  expect(label.getAttribute('data-motion')).toBe('static');
  expect(view.container.querySelector('section[data-motion="reveal"]')).toBeNull();
  const checkbox = view.container.querySelector('input[type="checkbox"]') as HTMLInputElement;
  await act(async () => checkbox.click());
  const persisted = JSON.parse(globalThis.localStorage.getItem('lilka:conversation-presentation:settings-motion-rm') ?? '{}');
  expect(persisted.showMetrics).toBe(true);
  await view.unmount();
});
