import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-07/08/09/10 + T8 Done-when:
// - props/variants/callbacks/aria/disabled preserved
// - click fires onClick; disabled does not fire
// - reduced-motion off: micro-interaction applied (data-motion="press")
// - reduced-motion on: no animation (data-motion="static")

type ChangeListener = (event: { matches: boolean }) => void;

function installDom() {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return window;
}

function stubMatchMedia(matches: boolean) {
  const listeners = new Set<ChangeListener>();
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: (_t: string, cb: ChangeListener) => listeners.add(cb),
    removeEventListener: (_t: string, cb: ChangeListener) => listeners.delete(cb),
  };
  (window as unknown as { matchMedia: (q: string) => typeof mql }).matchMedia = () => mql;
}

afterEach(() => {
  const w = globalThis.window as unknown as { happyDOM?: { abort: () => void } };
  w.happyDOM?.abort();
});

async function renderButton(props: Record<string, unknown> = {}, child: string = 'Go') {
  const { createRoot } = await import('react-dom/client');
  const { Button } = await import('@/client/lilka/components/atoms/Button/Button');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Button {...props}>{child}</Button>));
  return {
    btn: () => container.querySelector('button') as HTMLButtonElement,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('preserves variant/aria/type props and fires onClick on click', async () => {
  installDom();
  stubMatchMedia(false);
  let clicks = 0;
  const view = await renderButton({ variant: 'accent', 'aria-label': 'send', onClick: () => (clicks += 1) });
  const btn = view.btn();
  expect(btn.className).toContain('lk-btn');
  expect(btn.className).toContain('lk-accent');
  expect(btn.getAttribute('aria-label')).toBe('send');
  expect(btn.getAttribute('type')).toBe('button');
  await act(async () => btn.click());
  expect(clicks).toBe(1);
  await view.unmount();
});

it('does not fire onClick when disabled', async () => {
  installDom();
  stubMatchMedia(false);
  let clicks = 0;
  const view = await renderButton({ disabled: true, onClick: () => (clicks += 1) });
  const btn = view.btn();
  expect(btn.disabled).toBe(true);
  await act(async () => btn.click());
  expect(clicks).toBe(0);
  await view.unmount();
});

it('applies micro-interaction when reduced-motion is off', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await renderButton();
  const btn = view.btn();
  expect(btn.getAttribute('data-motion')).toBe('press');
  expect(btn.style.transition).toContain('transform');
  await view.unmount();
});

it('disables micro-interaction when reduced-motion is on', async () => {
  installDom();
  stubMatchMedia(true);
  const view = await renderButton();
  const btn = view.btn();
  expect(btn.getAttribute('data-motion')).toBe('static');
  await view.unmount();
});
