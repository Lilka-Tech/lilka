import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';

const main = {
  repositoryPath: '/repo',
  repositoryRelativePath: '.',
  worktreePath: '/repo',
  branch: 'main',
  detached: false,
  managed: false,
  isMain: true,
  assignedTo: [],
};
const feature = { ...main, worktreePath: '/worktrees/feature', branch: 'feature', baseBranch: 'main', managed: true, isMain: false };
const repositories = [{ repositoryPath: '/repo', repositoryRelativePath: '.', branches: ['main', 'feature', 'other'], worktrees: [main, feature] }];
const selection = { version: 1, members: [feature] };
let queryInput: any;
const invalidate = async () => {};
const utils = {
  worktreeRouter: { listProjectWorktrees: { invalidate }, queryWorkspaceChanges: { invalidate } },
  projectRouter: { queryProjectById: { invalidate, prefetch: invalidate }, getProjectSyncState: { prefetch: invalidate } },
};
mock.module('react-router-dom', () => ({ useSearchParams: () => [new URLSearchParams()], useNavigate: () => () => {} }));
mock.module('@/client/lilka/lib/routePrefetch', () => ({ prefetchRouteChunk: () => {} }));
mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({
  useActiveProject: () => ({ scope: { project: { localFolderPath: '/repo' } } }),
}));
mock.module('@/client/lilka/features/projects/views/workAuxiliaryNavigation', () => ({ useWorkAuxiliaryNavigation: () => {} }));
mock.module('@/client/lilka/features/projects/views/AgencyTasksPanel', () => ({ AgencyTasksPanel: () => null }));
mock.module('@/client/lilka/features/projects/views/BrokerReviewWorkspace', () => ({ BrokerReviewWorkspace: () => <div>Review</div> }));
mock.module('@/client/lilka/features/projects/views/ReviewPanelViewToggle', () => ({
  ReviewPanelViewToggle: ({ onViewChange }: any) => (
    <>
      <button type="button" onClick={() => onViewChange('files')}>
        Files
      </button>
      <button type="button" onClick={() => onViewChange('changes')}>
        Diff
      </button>
    </>
  ),
}));
mock.module('@/client/lilka/service', () => ({
  trpc: {
    useUtils: () => utils,
    projectRouter: {
      queryProjects: { useQuery: () => ({ data: [{ id: 'project', name: 'Project', localFolderPath: '/repo', updatedAt: new Date().toISOString() }] }) },
    },
    worktreeRouter: {
      listProjectWorktrees: { useQuery: () => ({ data: { repositories, selection } }) },
      listImportedLineages: { useQuery: () => ({ data: [] }) },
      openImportedLineage: { useMutation: () => ({}) },
      queryWorkspaceChanges: {
        useQuery: (input: any) => {
          queryInput = input;
          return { data: { changes: [] } };
        },
      },
    },
    conversationRouter: { queryConversationById: { useQuery: () => ({}) } },
    filesystemWatcherRouter: { subscribeFolderChanges: { useSubscription: () => {} } },
  },
}));

it('places branch controls below the review and switches branch and uncommitted comparisons', async () => {
  const browser = new Window();
  Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });
  const { createRoot } = await import('react-dom/client');
  const { WorkspaceChangesView } = await import('@/client/lilka/features/projects/views/WorkspaceChangesView');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const choose = async (label: string, value: string) => {
    const select = document.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
    expect(select).not.toBeNull();
    await act(async () => {
      select.value = value;
      select.dispatchEvent(new window.Event('change', { bubbles: true }));
    });
  };
  try {
    await act(async () => root.render(<WorkspaceChangesView projectId="project" />));
    expect(queryInput.comparison).toEqual({ baseBranch: 'main', headBranch: 'feature' });
    const footer = container.querySelector('.lk-diff-controls');
    expect(footer).not.toBeNull();
    expect(container.textContent?.indexOf('Review')).toBeLessThan(container.textContent?.indexOf('Compare branches') ?? 0);
    await choose('Compare branch', 'other');
    expect(queryInput.comparison).toEqual({ baseBranch: 'main', headBranch: 'other' });
    await choose('Diff mode', 'uncommitted');
    expect(queryInput.comparison).toBeUndefined();
    expect(document.querySelector('[aria-label="Base branch"]')).toBeNull();
    await act(async () => (Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Files') as HTMLButtonElement).click());
    expect(document.querySelector('[aria-label="Diff mode"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    browser.happyDOM.abort();
  }
});
