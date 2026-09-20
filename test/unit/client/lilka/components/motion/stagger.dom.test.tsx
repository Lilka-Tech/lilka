import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-03 + T6 Done-when:
// - reduced-motion off: Stagger wraps each child in an animated Reveal (incremental delay)
// - reduced-motion on: every child renders static, no animation
// - barrel index exports Reveal, Stagger, and the motion tokens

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

async function renderStagger() {
  const { createRoot } = await import('react-dom/client');
  const { Stagger } = await import('@/client/lilka/components/motion/Stagger');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <Stagger>
        <span>a</span>
        <span>b</span>
        <span>c</span>
      </Stagger>,
    ),
  );
  return {
    wrappers: () => [...container.querySelectorAll('[data-motion]')] as HTMLElement[],
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('wraps each child in an animated Reveal when reduced-motion is off', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await renderStagger();
  const wrappers = view.wrappers();
  expect(wrappers).toHaveLength(3);
  expect(wrappers.every((w) => w.getAttribute('data-motion') === 'reveal')).toBe(true);
  await view.unmount();
});

it('renders every child static when reduced-motion is on', async () => {
  installDom();
  stubMatchMedia(true);
  const view = await renderStagger();
  const wrappers = view.wrappers();
  expect(wrappers).toHaveLength(3);
  expect(wrappers.every((w) => w.getAttribute('data-motion') === 'static')).toBe(true);
  await view.unmount();
});

it('barrel index exports Reveal, Stagger and motion tokens', async () => {
  const motion = await import('@/client/lilka/components/motion');
  expect(typeof motion.Reveal).toBe('function');
  expect(typeof motion.Stagger).toBe('function');
  expect(motion.motionDurations.base).toBe(220);
  expect(motion.motionEasings.out).toBe('var(--ease-out)');
});
