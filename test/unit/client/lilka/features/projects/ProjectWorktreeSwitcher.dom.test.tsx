import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';

let relativePath = '.';
const noop = async () => undefined;
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => ({}),
    worktreeRouter: {
      listProjectWorktrees: {
        useQuery: () => ({
          data: {
            repositories: [
              {
                repositoryPath: '/project/repo',
                repositoryRelativePath: relativePath,
                worktrees: [
                  {
                    repositoryPath: '/project/repo',
                    repositoryRelativePath: relativePath,
                    worktreePath: '/project/repo',
                    branch: 'main',
                    isMain: true,
                    managed: false,
                    detached: false,
                    assignedTo: [],
                  },
                ],
              },
            ],
          },
        }),
      },
      setProjectWorkspace: { useMutation: () => ({ mutateAsync: noop, isPending: false }) },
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
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { createRoot } = await import('react-dom/client');
const { ProjectWorktreeSwitcher } = await import('@/client/lilka/features/projects/components/ProjectWorktreeSwitcher');
let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  container?.remove();
});
async function render(path: string) {
  relativePath = path;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root!.render(
      <MemoryRouter>
        <ProjectWorktreeSwitcher projectId="project" projectName="Project" />
      </MemoryRouter>,
    ),
  );
  return container;
}
it('renders the workspace without an intermediate separator for a root Git project', async () => {
  const element = await render('.');
  expect(element.textContent).not.toContain('›');
  expect(element.querySelector('button')).not.toBeNull();
});
it('renders both separators and the folder context for a nested Git project', async () => {
  const element = await render('api');
  expect(element.textContent?.match(/›/g)).toHaveLength(2);
  expect(element.textContent).toContain('api');
});
