import { afterEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const pending: Array<(value: { isDirectory: boolean; path: string }) => void> = [];
mock.module('@/client/lilka/service', () => ({
  trpcClient: { filesystemRouter: { getFileStat: { query: () => new Promise((resolve) => pending.push(resolve)) } } },
}));
const { ProjectProvider, useProject } = await import('@/client/lilka/features/code/contexts/ProjectContext');
let cleanup = () => {};
afterEach(() => {
  cleanup();
  pending.length = 0;
});
it('never publishes a previous checkout with a new boundary and ignores stale validation', async () => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    Node: browser.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const snapshots: Array<{ root: string; boundary?: string; status: string }> = [];
  function Probe() {
    const project = useProject();
    snapshots.push({ root: project.projectRoot, boundary: project.workspaceBoundaryRoot, status: project.projectRootStatus });
    return (
      <span>
        {project.projectRootStatus}:{project.projectRoot}
      </span>
    );
  }
  const container = document.createElement('div');
  const root = createRoot(container);
  cleanup = () => {
    act(() => root.unmount());
    browser.close();
  };
  const render = async (path: string) =>
    act(async () =>
      root.render(
        <ProjectProvider projectScopeId="fixture" overrideProjectRoot={path} workspaceBoundaryRoot={path}>
          <Probe />
        </ProjectProvider>,
      ),
    );
  await render('/main');
  await act(async () => pending.shift()!({ isDirectory: true, path: '/main' }));
  expect(container.textContent).toBe('ready:/main');
  const transition = snapshots.length;
  await render('/worktree');
  expect(container.textContent).toBe('loading:');
  expect(snapshots.at(-1)?.boundary).toBe('/worktree');
  expect(snapshots.slice(transition).every((snapshot) => snapshot.root === '')).toBe(true);
  const resolveStale = pending.shift()!;
  await render('/other');
  await act(async () => resolveStale({ isDirectory: true, path: '/worktree' }));
  expect(container.textContent).toBe('loading:');
  await act(async () => pending.shift()!({ isDirectory: true, path: '/other' }));
  expect(container.textContent).toBe('ready:/other');
  expect(snapshots.every((snapshot) => !snapshot.root || snapshot.root === snapshot.boundary)).toBe(true);
  expect(snapshots.every((snapshot) => Boolean(snapshot.boundary))).toBe(true);
  await render('/invalid');
  await act(async () => pending.shift()!({ isDirectory: false, path: '/invalid' }));
  expect(container.textContent).toBe('error:');
  expect(snapshots.at(-1)?.boundary).toBe('/invalid');
});
