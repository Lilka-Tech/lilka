import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Start from a clean module-mock registry so this file is order-independent
// when the whole web-harness suite runs in one process.
mock.restore();

// The reused harness subtree is exercised by its own desktop tests; here we
// verify the WEB WIRING only (WHARN-05/07/17): the /:projectId/harness route
// mounts ActiveProjectProvider → WebHarnessAccessGuard → HarnessLayout, and an
// empty harness renders without crashing.

let layoutEmpty = false;

mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  ActiveProjectProvider: ({ children }: { children: unknown }) => <div data-active-project-provider>{children as never}</div>,
}));
mock.module('@/client/web-harness/WebHarnessAccessGuard', () => ({
  WebHarnessAccessGuard: ({ children }: { children: unknown }) => <div data-guard="granted">{children as never}</div>,
}));
mock.module('@/client/lilka/features/projects/harness/HarnessLayout', () => ({
  HarnessLayout: () =>
    layoutEmpty ? (
      <div data-harness-layout data-harness-empty />
    ) : (
      <div data-harness-layout>
        <nav data-harness-section="agents">Agents</nav>
        <nav data-harness-section="memories">Memories</nav>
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
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  return browser;
}

let browser: Window;
beforeEach(() => {
  browser = installBrowser();
  layoutEmpty = false;
});
afterEach(() => {
  browser.happyDOM.abort();
});

async function renderAt(path: string) {
  const { MemoryRouter } = await import('react-router-dom');
  const { WebHarnessRoutes } = await import('@/client/web-harness/WebHarnessRoutes');
  const { createRoot } = await import('react-dom/client');
  const { createElement } = await import('react');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(WebHarnessRoutes))));
  return { container, root };
}

it('mounts the harness sections under provider+guard for a cloud project (WHARN-05/07)', async () => {
  const { container, root } = await renderAt('/proj-1/harness/resources/agents');
  expect(container.querySelector('[data-active-project-provider]')).not.toBeNull();
  expect(container.querySelector('[data-guard="granted"]')).not.toBeNull();
  expect(container.querySelector('[data-harness-layout]')).not.toBeNull();
  expect(container.querySelector('[data-harness-section="agents"]')).not.toBeNull();
  expect(container.querySelector('[data-project-picker]')).toBeNull();
  await act(async () => root.unmount());
});

it('renders an empty harness without crashing (WHARN-17)', async () => {
  layoutEmpty = true;
  const { container, root } = await renderAt('/proj-1/harness/resources/agents');
  const layout = container.querySelector('[data-harness-layout]');
  expect(layout).not.toBeNull();
  expect(layout?.hasAttribute('data-harness-empty')).toBe(true);
  expect(container.querySelector('[data-harness-section]')).toBeNull();
  await act(async () => root.unmount());
});
