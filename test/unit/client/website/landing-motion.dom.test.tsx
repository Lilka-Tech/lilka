import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-13/14/15 + T19 Done-when:
// - The landing renders an animated background; when prefers-reduced-motion is
//   active the background is present but not animated (static equivalent).
// - Copy / landmarks / headings are preserved (redesign must not drop content),
//   and the backdrop is decorative (aria-hidden) so it does not pollute a11y.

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
  // Remove the DOM globals this file installed so SSR-only sibling tests do not
  // observe a leaked `window`/`matchMedia` (which would flip reduced-motion state).
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'IntersectionObserver'] as const) {
    delete (globalThis as Record<string, unknown>)[key];
  }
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

it('renders an animated backdrop when reduced-motion is off', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await renderLanding();
  const backdrop = view.container.querySelector('.landing-backdrop');
  expect(backdrop).not.toBeNull();
  expect(backdrop?.classList.contains('is-animated')).toBe(true);
  // Decorative: must be hidden from the accessibility tree.
  expect(backdrop?.getAttribute('aria-hidden')).toBe('true');
  await view.unmount();
});

it('renders the backdrop static (not animated) when reduced-motion is on', async () => {
  installDom();
  stubMatchMedia(true);
  const view = await renderLanding();
  const backdrop = view.container.querySelector('.landing-backdrop');
  expect(backdrop).not.toBeNull();
  expect(backdrop?.classList.contains('is-animated')).toBe(false);
  await view.unmount();
});

it('preserves landmarks, hero heading and content after the redesign', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await renderLanding();
  const { container } = view;
  // Landmarks preserved.
  expect(container.querySelector('header.landing-header')).not.toBeNull();
  expect(container.querySelector('main')).not.toBeNull();
  expect(container.querySelector('footer.landing-footer')).not.toBeNull();
  // Single hero H1 with the real copy.
  const h1s = [...container.querySelectorAll('h1')];
  expect(h1s.length).toBe(1);
  const { landingCopy } = await import('@/client/website/copy/landing.en');
  expect(h1s[0]?.textContent).toContain(landingCopy.hero.title);
  await view.unmount();
});
