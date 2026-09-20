import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-03 + T5 Done-when:
// - reduced-motion off: Reveal applies animation (CSS transition)
// - reduced-motion on: renders static, no animation, content intact
// - preserves children/props (does not drop or replace children)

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

async function renderReveal(props: Record<string, unknown> = {}, child = 'content') {
  const { createRoot } = await import('react-dom/client');
  const { Reveal } = await import('@/client/lilka/components/motion/Reveal');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Reveal {...props}>{child}</Reveal>));
  return {
    el: () => container.querySelector('[data-motion]') as HTMLElement,
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('applies animation (CSS transition) when reduced-motion is off', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await renderReveal();
  const el = view.el();
  expect(el.getAttribute('data-motion')).toBe('reveal');
  expect(el.style.transition).toContain('opacity');
  await view.unmount();
});

it('renders static with no animation and intact content when reduced-motion is on', async () => {
  installDom();
  stubMatchMedia(true);
  const view = await renderReveal({}, 'still here');
  const el = view.el();
  expect(el.getAttribute('data-motion')).toBe('static');
  expect(el.style.transition).toBe('');
  expect(el.textContent).toBe('still here');
  await view.unmount();
});

it('preserves children regardless of motion state', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await renderReveal({}, 'preserved');
  expect(view.el().textContent).toBe('preserved');
  await view.unmount();
});
