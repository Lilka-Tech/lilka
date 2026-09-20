import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Start from a clean module-mock registry so this file is order-independent
// when the whole web-harness suite runs in one process.
mock.restore();

// Derived from spec RBUI-12 + T17 Done-when:
// - the web harness inherits the redesign THROUGH the shared lilka components,
//   with no divergence: a reskinned shared atom (Button) rendered inside the
//   web-harness chrome produces the exact same motion markup (data-motion) it
//   produces in lilka, and drops it under prefers-reduced-motion;
// - the harness routes keep the same structure: provider → guard → the reused
//   HarnessLayout, with the chrome still marking chat/home as omitted.

mock.module('@/client/lilka/contexts/WorkspaceChromeContext', () => ({
  WorkspaceChromeProvider: ({ children }: { children: unknown }) => <div data-chrome-provider>{children as never}</div>,
}));
mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  ActiveProjectProvider: ({ children }: { children: unknown }) => <div data-active-project-provider>{children as never}</div>,
}));
mock.module('@/client/web-harness/WebHarnessAccessGuard', () => ({
  WebHarnessAccessGuard: ({ children }: { children: unknown }) => <div data-guard="granted">{children as never}</div>,
}));
mock.module('@/client/lilka/features/projects/harness/HarnessLayout', () => ({
  HarnessLayout: () => (
    <div data-harness-layout>
      <nav data-harness-section="agents">Agents</nav>
    </div>
  ),
}));
mock.module('@/client/web-harness/WebHarnessProjectPicker', () => ({
  WebHarnessProjectPicker: () => <div data-project-picker />,
}));

function installBrowser() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    HTMLElement: browser.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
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

let browser: Window;
beforeEach(() => {
  browser = installBrowser();
});
afterEach(() => {
  browser.happyDOM.abort();
});

it('mounts the reused harness subtree under provider+guard with identical structure (RBUI-12)', async () => {
  stubMatchMedia(false);
  const { MemoryRouter } = await import('react-router-dom');
  const { WebHarnessRoutes } = await import('@/client/web-harness/WebHarnessRoutes');
  const { createRoot } = await import('react-dom/client');
  const { createElement } = await import('react');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: ['/proj-1/harness/resources/agents'] }, createElement(WebHarnessRoutes))));
  // The harness reuses the shared lilka components (no web-harness-specific fork).
  expect(container.querySelector('[data-active-project-provider]')).not.toBeNull();
  expect(container.querySelector('[data-guard="granted"]')).not.toBeNull();
  expect(container.querySelector('[data-harness-layout]')).not.toBeNull();
  expect(container.querySelector('[data-harness-section="agents"]')).not.toBeNull();
  await act(async () => root.unmount());
});

it('propagates the reskinned shared Button motion into the web-harness chrome (RBUI-12)', async () => {
  stubMatchMedia(false);
  const { WebHarnessChrome } = await import('@/client/web-harness/WebHarnessChrome');
  const { Button } = await import('@/client/lilka/components/atoms/Button');
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <WebHarnessChrome>
        <Button variant="accent">Run</Button>
      </WebHarnessChrome>,
    ),
  );
  const chrome = container.querySelector('[data-web-harness-chrome]');
  expect(chrome?.getAttribute('data-chat')).toBe('omitted');
  const btn = container.querySelector('button.lk-btn') as HTMLButtonElement;
  // Same motion markup the atom emits in lilka — proves propagation, no divergence.
  expect(btn.getAttribute('data-motion')).toBe('press');
  expect(btn.classList.contains('lk-btn-press')).toBe(true);
  await act(async () => root.unmount());
});

it('drops the shared Button motion under reduced-motion inside the harness chrome (RBUI-12)', async () => {
  stubMatchMedia(true);
  const { WebHarnessChrome } = await import('@/client/web-harness/WebHarnessChrome');
  const { Button } = await import('@/client/lilka/components/atoms/Button');
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <WebHarnessChrome>
        <Button variant="accent">Run</Button>
      </WebHarnessChrome>,
    ),
  );
  const btn = container.querySelector('button.lk-btn') as HTMLButtonElement;
  expect(btn.getAttribute('data-motion')).toBe('static');
  expect(btn.classList.contains('lk-btn-press')).toBe(false);
  await act(async () => root.unmount());
});
