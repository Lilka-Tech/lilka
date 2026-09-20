import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-04 + T3 Done-when:
// LandingPage consumes the central reduced-motion hook. When reduced-motion is
// active, the Tour shows its static poster (an <img>) instead of the <video>.
// This asserts the behavior is unchanged after consolidating onto the shared hook.

type ChangeListener = (event: { matches: boolean }) => void;

function installDom() {
  const window = new Window();
  Object.assign(globalThis, {
    window,
    document: window.document,
    navigator: window.navigator,
    HTMLElement: window.HTMLElement,
    IntersectionObserver: undefined,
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

async function renderLanding() {
  process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
  const { createRoot } = await import('react-dom/client');
  const { LandingPage } = await import('@/client/website/LandingPage');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<LandingPage />));
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('shows the Tour poster (static image) when reduced-motion is active', async () => {
  installDom();
  stubMatchMedia(true);
  const view = await renderLanding();
  const tours = [...view.container.querySelectorAll('.tour')];
  expect(tours.length).toBeGreaterThan(0);
  for (const tour of tours) {
    expect(tour.querySelector('img')).not.toBeNull();
    expect(tour.querySelector('video')).toBeNull();
  }
  await view.unmount();
});

it('renders the Tour video when reduced-motion is not active', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await renderLanding();
  const tours = [...view.container.querySelectorAll('.tour')];
  expect(tours.length).toBeGreaterThan(0);
  expect(tours.some((tour) => tour.querySelector('video') !== null)).toBe(true);
  await view.unmount();
});
