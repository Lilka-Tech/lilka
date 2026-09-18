import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Start from a clean module-mock registry so this file is order-independent
// when the whole web-harness suite runs in one process.
mock.restore();

// WHARN-06: the web harness must never render or route to chat or the desktop
// home. WorkspaceChromeProvider is reused so harness components that read the
// chrome context still work; the chrome itself exposes no chat/home surface.

mock.module('@/client/lilka/contexts/WorkspaceChromeContext', () => ({
  WorkspaceChromeProvider: ({ children }: { children: unknown }) => <div data-chrome-provider>{children as never}</div>,
}));

function installBrowser() {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
}

let browser: Window;
beforeEach(() => {
  browser = installBrowser();
});
afterEach(() => {
  browser.happyDOM.abort();
});

it('hosts the harness content and marks chat and home as omitted (WHARN-06)', async () => {
  const { WebHarnessChrome } = await import('@/client/web-harness/WebHarnessChrome');
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <WebHarnessChrome>
        <main data-harness-content>Harness</main>
      </WebHarnessChrome>,
    ),
  );

  const chrome = container.querySelector('[data-web-harness-chrome]');
  expect(chrome).not.toBeNull();
  expect(chrome?.getAttribute('data-chat')).toBe('omitted');
  expect(chrome?.getAttribute('data-home')).toBe('omitted');
  // The reused chrome provider still wraps the tree.
  expect(container.querySelector('[data-chrome-provider]')).not.toBeNull();
  // Harness content is preserved.
  expect(container.querySelector('[data-harness-content]')).not.toBeNull();
  await act(async () => root.unmount());
});

it('never renders a chat or home surface inside the chrome (WHARN-06)', async () => {
  const { WebHarnessChrome } = await import('@/client/web-harness/WebHarnessChrome');
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <WebHarnessChrome>
        <nav data-harness-section="agents">Agents</nav>
      </WebHarnessChrome>,
    ),
  );

  // Harness navigation is intact...
  expect(container.querySelector('[data-harness-section="agents"]')).not.toBeNull();
  // ...and no chat/home element leaked into the chrome.
  expect(container.querySelector('[data-chat-page]')).toBeNull();
  expect(container.querySelector('[data-home-page]')).toBeNull();
  expect(container.querySelector('[data-app-shell]')).toBeNull();
  await act(async () => root.unmount());
});
