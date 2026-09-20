import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-04 + T2 Done-when:
// - returns a boolean reactive to matchMedia('(prefers-reduced-motion: reduce)')
// - SSR / no-matchMedia environment does not break (defaults to false)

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

/** Controllable matchMedia stub: lets a test flip `matches` and fire a change event. */
function stubMatchMedia(initialMatches: boolean) {
  const listeners = new Set<ChangeListener>();
  const state = { matches: initialMatches };
  const mql = {
    get matches() {
      return state.matches;
    },
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: (_type: string, cb: ChangeListener) => listeners.add(cb),
    removeEventListener: (_type: string, cb: ChangeListener) => listeners.delete(cb),
  };
  (window as unknown as { matchMedia: (q: string) => typeof mql }).matchMedia = () => mql;
  return {
    emit(next: boolean) {
      state.matches = next;
      for (const cb of listeners) cb({ matches: next });
    },
  };
}

afterEach(() => {
  const w = globalThis.window as unknown as { happyDOM?: { abort: () => void } };
  w.happyDOM?.abort();
});

async function renderProbe() {
  const { createRoot } = await import('react-dom/client');
  const { useReducedMotion } = await import('@/client/lilka/hooks/useReducedMotion');
  let value: boolean | undefined;
  function Probe() {
    value = useReducedMotion();
    return null;
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Probe />));
  return {
    read: () => value,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('returns false when prefers-reduced-motion is not active', async () => {
  installDom();
  stubMatchMedia(false);
  const probe = await renderProbe();
  expect(probe.read()).toBe(false);
  await probe.unmount();
});

it('returns true when prefers-reduced-motion is active', async () => {
  installDom();
  stubMatchMedia(true);
  const probe = await renderProbe();
  expect(probe.read()).toBe(true);
  await probe.unmount();
});

it('reacts to a media query change event', async () => {
  installDom();
  const media = stubMatchMedia(false);
  const probe = await renderProbe();
  expect(probe.read()).toBe(false);
  await act(async () => media.emit(true));
  expect(probe.read()).toBe(true);
  await probe.unmount();
});

it('defaults to false when matchMedia is unavailable (SSR-safe)', async () => {
  installDom();
  (window as unknown as { matchMedia?: unknown }).matchMedia = undefined;
  const probe = await renderProbe();
  expect(probe.read()).toBe(false);
  await probe.unmount();
});

// First-paint value (before the post-mount effect runs) must equal the media
// query's current `matches`, not its negation. Tested directly via the exported
// initializer so the synchronous initial render is covered independently of the
// effect that keeps the value in sync afterwards.
it('initial value matches the media query when reduced-motion is active', async () => {
  installDom();
  stubMatchMedia(true);
  const { readInitialReducedMotion } = await import('@/client/lilka/hooks/useReducedMotion');
  expect(readInitialReducedMotion()).toBe(true);
});

it('initial value matches the media query when reduced-motion is inactive', async () => {
  installDom();
  stubMatchMedia(false);
  const { readInitialReducedMotion } = await import('@/client/lilka/hooks/useReducedMotion');
  expect(readInitialReducedMotion()).toBe(false);
});

it('initial value defaults to false when matchMedia is unavailable', async () => {
  installDom();
  (window as unknown as { matchMedia?: unknown }).matchMedia = undefined;
  const { readInitialReducedMotion } = await import('@/client/lilka/hooks/useReducedMotion');
  expect(readInitialReducedMotion()).toBe(false);
});
