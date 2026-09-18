import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

// Start from a clean module-mock registry so this file is order-independent
// when the whole web-harness suite runs in one process.
mock.restore();

// listMyProjects result, mutated per test. WHARN-04/AD-015: only cloud
// (visibility === 'shared') projects may appear or be selectable.
let projectsResult: { data: Array<{ id: string; name: string; visibility: string }>; isLoading: boolean; isError: boolean };

mock.module('@/client/lilka/service', () => ({
  apiTrpc: { projectRouter: { listMyProjects: { useQuery: () => projectsResult } } },
}));

const { WebHarnessProjectPicker, selectCloudProjects } = await import('@/client/web-harness/WebHarnessProjectPicker');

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

it('lists only cloud projects and never a purely local one (WHARN-04)', async () => {
  projectsResult = {
    isLoading: false,
    isError: false,
    data: [
      { id: 'cloud-1', name: 'Cloud Alpha', visibility: 'shared' },
      { id: 'local-1', name: 'Local Beta', visibility: 'private' },
      { id: 'cloud-2', name: 'Cloud Gamma', visibility: 'shared' },
    ],
  };
  // Pure selector: local project is filtered out.
  expect(selectCloudProjects(projectsResult.data).map((p) => p.id)).toEqual(['cloud-1', 'cloud-2']);

  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(<WebHarnessProjectPicker onSelect={() => {}} />));

  expect(container.textContent).toContain('Cloud Alpha');
  expect(container.textContent).toContain('Cloud Gamma');
  expect(container.textContent).not.toContain('Local Beta');
  expect(container.querySelector('[data-project-id="local-1"]')).toBeNull();
  expect(container.querySelectorAll('[data-project-id]').length).toBe(2);
  await act(async () => root.unmount());
});

it('navigates to the selected cloud project on click', async () => {
  projectsResult = {
    isLoading: false,
    isError: false,
    data: [{ id: 'cloud-1', name: 'Cloud Alpha', visibility: 'shared' }],
  };
  let selected: string | null = null;

  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <WebHarnessProjectPicker
        onSelect={(id) => {
          selected = id;
        }}
      />,
    ),
  );

  const button = container.querySelector('[data-project-id="cloud-1"]') as HTMLButtonElement | null;
  expect(button).not.toBeNull();
  await act(async () => button?.click());
  expect(selected).toBe('cloud-1');
  await act(async () => root.unmount());
});
