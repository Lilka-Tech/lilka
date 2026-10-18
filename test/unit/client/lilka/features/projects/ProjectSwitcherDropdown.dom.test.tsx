import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';

const noop = async () => undefined;
mock.module('@/client/lilka/lib/routePrefetch', () => ({ prefetchRouteChunk: noop }));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      projectRouter: { queryProjectById: { prefetch: noop }, getProjectSyncState: { prefetch: noop } },
    }),
    projectRouter: {
      queryProjects: { useQuery: () => ({ data: [{ id: 'project-one', name: 'Project One', localFolderPath: '/repo', updatedAt: '2026-10-10' }] }) },
    },
  },
}));
const browser = new Window();
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  HTMLElement: browser.HTMLElement,
  Node: browser.Node,
  MouseEvent: browser.MouseEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import('react-dom/client');
const { ProjectSwitcherDropdown } = await import('@/client/lilka/features/projects/components/ProjectSwitcherDropdown');
let root: Root;
let container: HTMLDivElement;
function Location() {
  return <output>{useLocation().pathname}</output>;
}
beforeEach(async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <MemoryRouter>
        <ProjectSwitcherDropdown currentProjectId="project-one" currentProjectName="Project One" />
        <Location />
      </MemoryRouter>,
    ),
  );
  await act(async () => container.querySelector('button')!.click());
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
it('shows only project names and navigates without changing workspace selection', async () => {
  expect(document.querySelector('[role="group"]')).toBeNull();
  expect(document.querySelector<HTMLElement>('[role="menu"]')!.style.background).toBe('var(--lk-panel-solid)');
  expect(container.querySelector('button')!.textContent).toContain('Project One');
  expect(container.querySelector('button')!.textContent).not.toContain('feature');
  await act(async () => document.querySelector<HTMLButtonElement>('[role="menuitemradio"]')!.click());
  expect(container.querySelector('output')!.textContent).toBe('/projects/project-one/work');
});
