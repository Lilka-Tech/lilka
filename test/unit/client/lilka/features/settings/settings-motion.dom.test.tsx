import { afterEach, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act, useState } from 'react';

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
  const w = globalThis.window as unknown as { happyDOM?: { abort: () => void } } | undefined;
  w?.happyDOM?.abort();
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

it('removes show-generation-metrics toggle from SettingsPage Appearance section', () => {
  const source = readFileSync(join(process.cwd(), 'src/client/lilka/features/settings/SettingsPage.tsx'), 'utf-8');
  expect(source).not.toContain('ConversationPresentationSettings');
});

it('toggling a settings switch updates state and drops motion under prefers-reduced-motion', async () => {
  installDom();
  stubMatchMedia(true);
  const { Toggle } = await import('@/client/lilka/components/molecules/Toggle/Toggle');

  function Probe() {
    const [on, setOn] = useState(false);
    return <Toggle on={on} ariaLabel="Reduced motion switch" onChange={setOn} />;
  }

  const view = await render(<Probe />);
  const toggle = view.container.querySelector('[role="switch"]') as HTMLButtonElement;
  const thumb = view.container.querySelector('[role="switch"] span span') as HTMLElement;
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(thumb.style.transition).toBe('none');
  await act(async () => toggle.click());
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  await view.unmount();
});
