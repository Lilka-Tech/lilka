import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { act } from 'react';

// Derived from spec RBUI-07/08/10 + T11 Done-when:
// - Toggle: controlled state, onChange, aria (role/aria-checked/aria-label) preserved
// - Slider: onChange, aria-label/aria-valuetext preserved
// - reduced-motion disables the animation (transition removed on the moving parts)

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

it('Toggle preserves role/aria-checked/label and fires onChange with next value', async () => {
  installDom();
  stubMatchMedia(false);
  const { Toggle } = await import('@/client/lilka/components/molecules/Toggle/Toggle');
  let next: boolean | undefined;
  const view = await render(<Toggle on={false} ariaLabel="dark mode" onChange={(v) => (next = v)} />);
  const btn = view.container.querySelector('[role="switch"]') as HTMLButtonElement;
  expect(btn.getAttribute('aria-checked')).toBe('false');
  expect(btn.getAttribute('aria-label')).toBe('dark mode');
  await act(async () => btn.click());
  expect(next).toBe(true);
  await view.unmount();
});

it('Toggle disabled does not fire onChange', async () => {
  installDom();
  stubMatchMedia(false);
  const { Toggle } = await import('@/client/lilka/components/molecules/Toggle/Toggle');
  let called = false;
  const view = await render(<Toggle on={false} disabled onChange={() => (called = true)} />);
  const btn = view.container.querySelector('[role="switch"]') as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  await act(async () => btn.click());
  expect(called).toBe(false);
  await view.unmount();
});

it('Slider preserves aria-label/aria-valuetext and fires onChange', async () => {
  installDom();
  stubMatchMedia(false);
  const { Slider } = await import('@/client/lilka/components/molecules/Slider/Slider');
  let value: number | undefined;
  const view = await render(<Slider label="Temp" value={0.5} min={0} max={1} step={0.1} onChange={(v) => (value = v)} />);
  const input = view.container.querySelector('input[type="range"]') as HTMLInputElement;
  expect(input.getAttribute('aria-label')).toBe('Temp');
  expect(input.getAttribute('aria-valuetext')).toBe('0.5');
  const setter = Object.getOwnPropertyDescriptor(
    (window as unknown as { HTMLInputElement: { prototype: object } }).HTMLInputElement.prototype,
    'value',
  )?.set;
  setter?.call(input, '0.7');
  await act(async () => input.dispatchEvent(new (window as unknown as { Event: typeof Event }).Event('input', { bubbles: true })));
  expect(value).toBeCloseTo(0.7, 5);
  await view.unmount();
});

it('Toggle removes transition animation under reduced-motion', async () => {
  installDom();
  stubMatchMedia(true);
  const { Toggle } = await import('@/client/lilka/components/molecules/Toggle/Toggle');
  const view = await render(<Toggle on={true} ariaLabel="x" />);
  const track = view.container.querySelector('[aria-hidden="true"]') as HTMLElement;
  expect(track.style.transition).toBe('none');
  await view.unmount();
});
