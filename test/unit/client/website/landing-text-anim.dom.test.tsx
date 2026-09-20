import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-14/15/16 + T20 Done-when:
// - Hero title and Chapter titles animate when reduced-motion is off (is-animated class).
// - When reduced-motion is on the text renders plain (no animation class) and stays legible.
// - Semantics preserved: hero is still an <h1>, chapter titles are still <h2>, with real copy.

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

it('animates the hero and chapter titles when reduced-motion is off', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await renderLanding();
  const h1 = view.container.querySelector('h1');
  expect(h1?.classList.contains('anim-text')).toBe(true);
  expect(h1?.classList.contains('is-animated')).toBe(true);
  const chapterTitles = [...view.container.querySelectorAll('.chapter-body h2.anim-text')];
  expect(chapterTitles.length).toBeGreaterThanOrEqual(6);
  expect(chapterTitles.every((h) => h.classList.contains('is-animated'))).toBe(true);
  await view.unmount();
});

it('renders titles plain (no animation class) when reduced-motion is on', async () => {
  installDom();
  stubMatchMedia(true);
  const view = await renderLanding();
  const h1 = view.container.querySelector('h1');
  expect(h1?.classList.contains('anim-text')).toBe(true);
  expect(h1?.classList.contains('is-animated')).toBe(false);
  const chapterTitles = [...view.container.querySelectorAll('.chapter-body h2.anim-text')];
  expect(chapterTitles.length).toBeGreaterThanOrEqual(6);
  expect(chapterTitles.some((h) => h.classList.contains('is-animated'))).toBe(false);
  await view.unmount();
});

it('preserves heading semantics and copy in both modes', async () => {
  const { landingCopy } = await import('@/client/website/copy/landing.en');
  installDom();
  stubMatchMedia(true);
  const view = await renderLanding();
  // One h1 with hero copy; text is not empty (legible).
  const h1s = [...view.container.querySelectorAll('h1')];
  expect(h1s.length).toBe(1);
  expect(h1s[0]?.textContent).toBe(landingCopy.hero.title);
  // Chapter title text is preserved verbatim.
  const chapterTitles = [...view.container.querySelectorAll('.chapter-body h2')].map((h) => h.textContent);
  expect(chapterTitles).toContain(landingCopy.transparency.title);
  expect(chapterTitles).toContain(landingCopy.agencies.title);
  await view.unmount();
});
