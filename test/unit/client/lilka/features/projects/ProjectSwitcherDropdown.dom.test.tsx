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
    notificationRouter: {
      queryProjectActivity: {
        useQuery: () => ({ data: [] }),
      },
    },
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
  browser.localStorage.clear();
  Object.assign(globalThis, { localStorage: browser.localStorage, KeyboardEvent: browser.KeyboardEvent });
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

it('reorders projects with Alt+ArrowUp/Down and persists order for shared consumers', async () => {
  const { readProjectOrder } = await import('@/client/lilka/lib/projectOrderStorage');
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={['/projects/project-one/work']}>
        <ProjectSwitcherDropdown currentProjectId="project-one" currentProjectName="Project One" />
      </MemoryRouter>,
    ),
  );
  await act(async () => container.querySelector('button')!.click());

  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  const initialItems = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
  expect(initialItems.map((el) => el.dataset.projectId)).toEqual(['project-one', 'project-two']);

  await act(async () => {
    initialItems[1]!.focus();
    menu.dispatchEvent(new browser.KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, bubbles: true }));
  });

  const reorderedItems = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
  expect(reorderedItems.map((el) => el.dataset.projectId)).toEqual(['project-two', 'project-one']);
  expect(readProjectOrder()).toEqual(['project-two', 'project-one']);
});
