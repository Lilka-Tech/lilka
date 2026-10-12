import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';

const main = { repositoryPath: '/repo', repositoryRelativePath: '.', worktreePath: '/repo', branch: 'main', isMain: true };
const branch = { ...main, worktreePath: '/worktrees/feature', branch: 'feature', isMain: false };
const other = { repositoryPath: '/other', repositoryRelativePath: 'other', worktreePath: '/other', branch: 'main', isMain: true };
const data = {
  repositories: [
    { repositoryPath: '/repo', repositoryRelativePath: '.', worktrees: [main, branch] },
    { repositoryPath: '/other', repositoryRelativePath: 'other', worktrees: [other] },
  ],
  selection: { version: 1, members: [main, other] },
};
const writes: any[] = [];
const noop = async () => undefined;
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({
      worktreeRouter: { listProjectWorktrees: { invalidate: noop }, queryWorkspaceChanges: { invalidate: noop } },
      projectRouter: { queryProjectById: { invalidate: noop } },
    }),
    worktreeRouter: {
      listProjectWorktrees: {
        useQuery: () => ({ data, isLoading: false }),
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
const { ProjectWorktreeSwitcher } = await import('@/client/lilka/features/projects/components/ProjectWorktreeSwitcher');
let root: Root;
let container: HTMLDivElement;
beforeEach(async () => {
  writes.length = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<ProjectWorktreeSwitcher projectId="project-one" projectName="Project One" />));
  await act(async () => container.querySelector('button')!.click());
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
it('lists worktrees grouped by repository and preserves other repositories on selection', async () => {
  const menu = document.querySelector('[role="menu"]')!;
  expect(menu.querySelectorAll('[role="group"]').length).toBeGreaterThan(0);
  expect(menu.textContent).toContain('other');
  expect(menu.textContent).toContain('feature');
  const button = [...menu.querySelectorAll('button')].find((button) => button.textContent?.includes('feature'))!;
  await act(async () => button.click());
  expect(writes).toHaveLength(1);
  expect(writes[0].projectId).toBe('project-one');
  expect(writes[0].selection.members.map((member: any) => member.worktreePath)).toEqual(['/worktrees/feature', '/other']);
  expect(document.querySelector('[role="menu"]')).toBeNull();
});
