import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-13/16 + T22 Done-when:
// - SEO per route is unchanged by the redesign: applyPageSeo must set the title,
//   description, canonical URL and og:title exactly as declared in seo.ts for
//   each preserved route (/, /lilka, /privacy, /retention, /terms, /contribute, /contributors).
// - The landing keeps its accessible structure: a single H1, alt text on tour
//   posters, and named landmarks.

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
  const mql = {
    matches,
    media: '(prefers-reduced-motion: reduce)',
    addEventListener: (_t: string, _cb: ChangeListener) => undefined,
    removeEventListener: (_t: string, _cb: ChangeListener) => undefined,
  };
  (window as unknown as { matchMedia: (q: string) => typeof mql }).matchMedia = () => mql;
}

afterEach(() => {
  const w = globalThis.window as unknown as { happyDOM?: { abort: () => void } };
  w.happyDOM?.abort();
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'IntersectionObserver'] as const) {
    delete (globalThis as Record<string, unknown>)[key];
  }
});

const ROUTES = ['/', '/lilka', '/privacy', '/retention', '/terms', '/contribute', '/contributors'] as const;

it('applies unchanged SEO metadata for every preserved route', async () => {
  installDom();
  stubMatchMedia(false);
  const { applyPageSeo, getPageSeo, SITE_ORIGIN, DEFAULT_OG_IMAGE } = await import('@/client/website/seo');

  for (const route of ROUTES) {
    applyPageSeo(route);
    const seo = getPageSeo(route);
    // Title / description match the declared SEO for the route exactly.
    expect(document.title).toBe(seo.title);
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(seo.description);
    // Canonical URL derives from the declared canonicalPath, unchanged.
    const expectedCanonical = `${SITE_ORIGIN}${seo.canonicalPath === '/' ? '' : seo.canonicalPath}`;
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(expectedCanonical);
    // OpenGraph title mirrors the page title; og:image is the shared default.
    expect(document.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(seo.title);
    expect(document.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(DEFAULT_OG_IMAGE);
    // Document language matches the declared lang.
    expect(document.documentElement.lang).toBe(seo.lang);
  }
});

it('keeps accessible landing structure: one h1, alt posters, named landmarks', async () => {
  installDom();
  stubMatchMedia(true); // reduced -> tours render <img> posters with alt text
  process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
  const { createRoot } = await import('react-dom/client');
  const { LandingPage } = await import('@/client/website/LandingPage');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<LandingPage />));

  // Exactly one h1.
  expect(container.querySelectorAll('h1').length).toBe(1);
  // Named landmarks preserved.
  expect(container.querySelector('nav[aria-label="Main navigation"]')).not.toBeNull();
  expect(container.querySelector('main')).not.toBeNull();
  // Every tour poster image carries non-empty alt text.
  const posters = [...container.querySelectorAll('.tour img')];
  expect(posters.length).toBeGreaterThan(0);
  for (const img of posters) {
    expect((img.getAttribute('alt') ?? '').length).toBeGreaterThan(0);
  }

  await act(async () => root.unmount());
  container.remove();
});
