import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act } from 'react';

// Derived from spec RBUI-07/08/10 + T9 Done-when:
// each atom preserves API/aria; motion is disabled under reduced-motion.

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

it('Chip preserves tone class + aria and animates when motion is on', async () => {
  installDom();
  stubMatchMedia(false);
  const { Chip } = await import('@/client/lilka/components/atoms/Chip/Chip');
  const view = await render(
    <Chip tone="accent" aria-label="tag">
      hi
    </Chip>,
  );
  const el = view.container.querySelector('span') as HTMLElement;
  expect(el.className).toContain('lk-chip');
  expect(el.className).toContain('lk-accent');
  expect(el.getAttribute('aria-label')).toBe('tag');
  expect(el.getAttribute('data-motion')).toBe('full');
  expect(el.textContent).toContain('hi');
  await view.unmount();
});

it('Chip disables motion under reduced-motion', async () => {
  installDom();
  stubMatchMedia(true);
  const { Chip } = await import('@/client/lilka/components/atoms/Chip/Chip');
  const view = await render(<Chip>x</Chip>);
  const el = view.container.querySelector('span') as HTMLElement;
  expect(el.getAttribute('data-motion')).toBe('reduce');
  expect(el.className).toContain('lk-chip');
  await view.unmount();
});

it('Dot preserves status class + aria-label and reflects motion state', async () => {
  installDom();
  stubMatchMedia(false);
  const { Dot } = await import('@/client/lilka/components/atoms/Dot/Dot');
  const view = await render(<Dot status="run" ariaLabel="running" />);
  const el = view.container.querySelector('span') as HTMLElement;
  expect(el.className).toContain('lk-dot');
  expect(el.className).toContain('lk-run');
  expect(el.getAttribute('aria-label')).toBe('running');
  expect(el.getAttribute('role')).toBe('img');
  expect(el.getAttribute('data-motion')).toBe('full');
  await view.unmount();
});

it('Dot pulse is disabled under reduced-motion (data-motion reduce)', async () => {
  installDom();
  stubMatchMedia(true);
  const { Dot } = await import('@/client/lilka/components/atoms/Dot/Dot');
  const view = await render(<Dot status="run" />);
  const el = view.container.querySelector('span') as HTMLElement;
  expect(el.getAttribute('aria-hidden')).toBe('true');
  expect(el.getAttribute('data-motion')).toBe('reduce');
  await view.unmount();
});

it('Kbd preserves className/children and reflects motion state', async () => {
  installDom();
  stubMatchMedia(false);
  const { Kbd } = await import('@/client/lilka/components/atoms/Kbd/Kbd');
  const view = await render(<Kbd className="extra">⌘K</Kbd>);
  const el = view.container.querySelector('span') as HTMLElement;
  expect(el.className).toContain('lk-kbd');
  expect(el.className).toContain('extra');
  expect(el.textContent).toBe('⌘K');
  expect(el.getAttribute('data-motion')).toBe('full');
  await view.unmount();
});

it('Tooltip injects data-tip onto its single child unchanged', async () => {
  installDom();
  stubMatchMedia(false);
  const { Tooltip } = await import('@/client/lilka/components/atoms/Tooltip/Tooltip');
  const view = await render(
    <Tooltip label="hint">
      <button type="button">child</button>
    </Tooltip>,
  );
  const el = view.container.querySelector('button') as HTMLElement;
  expect(el.getAttribute('data-tip')).toBe('hint');
  expect(el.textContent).toBe('child');
  await view.unmount();
});
