import { afterEach, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Derived from spec RBUI-14/15/16 + T21 Done-when:
// - Nav/CTA carry micro-interaction hooks when motion is allowed; the same hooks
//   are gated off via an `is-reduced` marker on the shell when reduced-motion is on.
// - Routes and content are preserved (nav links, CTA copy, legal card links).
// - The legal and contribute pages share the reduced-aware shell pattern.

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
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'IntersectionObserver'] as const) {
    delete (globalThis as Record<string, unknown>)[key];
  }
});

async function render(component: 'landing' | 'legal' | 'contribute') {
  process.env.VITE_LILKA_APP_URL = 'https://app.lilka.test/workspace';
  const { createRoot } = await import('react-dom/client');
  const mod = await import('@/client/website/LandingPage');
  const legal = await import('@/client/website/LegalPage');
  const contribute = await import('@/client/website/ContributePage');
  const element =
    component === 'landing' ? <mod.LandingPage /> : component === 'legal' ? <legal.LegalPage kind="privacy" /> : <contribute.ContributePage />;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(element));
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

it('exposes CTA/nav micro-interaction hooks when reduced-motion is off', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await render('landing');
  const shell = view.container.querySelector('.site-shell.landing');
  expect(shell?.classList.contains('is-reduced')).toBe(false);
  // CTA carries the interactive hook the CSS animates.
  expect(view.container.querySelector('.landing-cta-interactive')).not.toBeNull();
  // Nav links preserved (routes/anchors intact).
  const navLinks = [...view.container.querySelectorAll('.landing-nav-links a')];
  expect(navLinks.length).toBeGreaterThanOrEqual(4);
  await view.unmount();
});

it('marks the shell is-reduced so micro-interactions are disabled when reduced-motion is on', async () => {
  installDom();
  stubMatchMedia(true);
  const view = await render('landing');
  const shell = view.container.querySelector('.site-shell.landing');
  expect(shell?.classList.contains('is-reduced')).toBe(true);
  // Content and CTA still present (only motion is gated, not content).
  const { landingCopy } = await import('@/client/website/copy/landing.en');
  expect(view.container.querySelector('.landing-cta-interactive')?.textContent).toBe(landingCopy.download.button);
  await view.unmount();
});

it('preserves landing routes/content regardless of motion state', async () => {
  installDom();
  stubMatchMedia(false);
  const view = await render('landing');
  const footerHrefs = [...view.container.querySelectorAll('footer.landing-footer a')].map((a) => a.getAttribute('href'));
  for (const route of ['/privacy', '/retention', '/terms', '/contribute', '/contributors']) {
    expect(footerHrefs).toContain(route);
  }
  await view.unmount();
});

it('applies the reduced-aware shell to legal and contribute pages', async () => {
  installDom();
  stubMatchMedia(true);
  const legalView = await render('legal');
  expect(legalView.container.querySelector('.legal-shell.is-reduced')).not.toBeNull();
  // Content preserved: privacy heading and related links present.
  expect(legalView.container.querySelector('h1')?.textContent).toContain('Privacy');
  await legalView.unmount();

  const contributeView = await render('contribute');
  expect(contributeView.container.querySelector('.legal-shell.is-reduced')).not.toBeNull();
  expect(contributeView.container.textContent).toContain('Record your acceptance on the PR');
  await contributeView.unmount();
});
