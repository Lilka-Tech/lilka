import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';

const main = { repositoryPath: '/repo', repositoryRelativePath: '.', worktreePath: '/repo', branch: 'main', isMain: true };
const branch = { ...main, worktreePath: '/worktrees/feature', branch: 'feature', isMain: false };
const other = { repositoryPath: '/other', repositoryRelativePath: 'other', worktreePath: '/other', branch: 'main', isMain: true };
const data = {
  repositories: [
    { repositoryRelativePath: '.', worktrees: [main, branch] },
    { repositoryRelativePath: 'other', worktrees: [other] },
  ],
  selection: { version: 1, members: [main, other] },
};
const writes: any[] = [];
const requests: any[] = [];
const noop = async () => undefined;
mock.module('@/client/lilka/lib/routePrefetch', () => ({ prefetchRouteChunk: noop }));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      worktreeRouter: { listProjectWorktrees: { invalidate: noop }, queryWorkspaceChanges: { invalidate: noop } },
      projectRouter: { queryProjectById: { invalidate: noop, prefetch: noop }, getProjectSyncState: { prefetch: noop } },
    }),
    projectRouter: {
      queryProjects: { useQuery: () => ({ data: [{ id: 'project-one', name: 'Project One', localFolderPath: '/repo', updatedAt: '2026-10-10' }] }) },
    },
    worktreeRouter: {
      listProjectWorktrees: {
        useQuery: (_input: any, options: any) => {
          requests.push(options);
          return { data, isLoading: false };
        },
      },
      setProjectWorkspace: {
        useMutation: () => ({
          mutateAsync: async (input: any) => {
            writes.push(input);
          },
          isPending: false,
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
beforeEach(async () => {
  writes.length = 0;
  requests.length = 0;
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
async function expand() {
  await act(async () => document.querySelector<HTMLButtonElement>('button[aria-controls="project-worktrees-project-one"]')!.click());
}
it('nests worktrees inside a project disclosure and preserves other repositories on selection', async () => {
  expect(document.querySelector('[role="group"]')).toBeNull();
  expect(requests.some((options) => options.enabled === false)).toBe(true);
  await expand();
  const group = document.querySelector('[role="group"]')!;
  expect(group.textContent).toContain('feature');
  expect(group.textContent).not.toContain('Project One');
  const button = [...group.querySelectorAll('button')].find((button) => button.textContent?.includes('feature'))!;
  await act(async () => button.click());
  expect(writes).toHaveLength(1);
  expect(writes[0].projectId).toBe('project-one');
  expect(writes[0].selection.members.map((member: any) => member.worktreePath)).toEqual(['/worktrees/feature', '/other']);
  expect(container.querySelector('output')!.textContent).toBe('/projects/project-one/work');
  expect(document.querySelector('[role="menu"]')).toBeNull();
});
it('collapses without navigating and opens the parent project without changing its workspace', async () => {
  await expand();
  await expand();
  expect(document.querySelector('[role="group"]')).toBeNull();
  await act(async () => document.querySelector<HTMLButtonElement>('[role="menuitemradio"]')!.click());
  expect(writes).toHaveLength(0);
  expect(container.querySelector('output')!.textContent).toBe('/projects/project-one/work');
});
