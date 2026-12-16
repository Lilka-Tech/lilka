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
      queryProjects: {
        useQuery: () => ({
          data: [
            { id: 'project-one', name: 'Project One', localFolderPath: '/repo', updatedAt: '2026-10-10' },
            { id: 'project-two', name: 'Project Two', localFolderPath: '/repo-2', updatedAt: '2026-10-09' },
          ],
        }),
      },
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

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

it('shows only project names without per-row gear icons and navigates to Work from Work', async () => {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/projects/project-one/work']}>
        <ProjectSwitcherDropdown currentProjectId="project-one" currentProjectName="Project One" />
        <Location />
      </MemoryRouter>,
    ),
  );
  await act(async () => container.querySelector('button')!.click());

  expect(document.querySelector('[role="group"]')).toBeNull();
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  expect(menu.style.background).toBe('var(--lk-panel-solid)');
  // Gear icons were moved outside the dropdown to the titlebar next to the switcher.
  expect(menu.querySelectorAll('button').length).toBe(2);
  expect(container.querySelector('button')!.textContent).toContain('Project One');

  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
  await act(async () => items[1]!.click());
  expect(container.querySelector('output')!.textContent).toBe('/projects/project-two/work');
});

it('preserves the active Harness section when switching projects from Harness', async () => {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/projects/project-one/harness/resources/hooks/user:default-safety/hooks']}>
        <ProjectSwitcherDropdown currentProjectId="project-one" currentProjectName="Project One" />
        <Location />
      </MemoryRouter>,
    ),
  );
  await act(async () => container.querySelector('button')!.click());

  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
  await act(async () => items[1]!.click());
  expect(container.querySelector('output')!.textContent).toBe('/projects/project-two/harness/resources/hooks');
});
