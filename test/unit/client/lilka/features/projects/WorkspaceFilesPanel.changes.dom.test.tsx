import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';

// Regression: the chat surface's right panel (WorkspaceFilesPanel) must render the
// diff when the "Changes" auxiliary view is active. Previously it only redirected
// away from 'changes' and never mounted a ChangesPanel, so the diff was invisible
// on the chat surface. This test drives the Changes toggle and asserts the panel
// renders the changes fed by queryWorkspaceChanges.

const changesFixture = [
  {
    repositoryId: '/repo',
    repositoryRelativePath: '.',
    path: 'src/example.ts',
    status: 'modified' as const,
    changeArea: 'unstaged' as const,
    hunks: [{ oldStart: 1, oldCount: 1, newStart: 1, newCount: 1, lines: [{ type: '+' as const, content: 'const changed = true', newLineNumber: 1 }] }],
  },
];

mock.module('@/client/lilka/features/code/hooks/useMonacoEditor', () => ({ useMonacoEditor: () => ({}) }));
mock.module('@/client/lilka/features/chat/sideChatTargets', () => ({ registerSideChatPanelActivator: () => {} }));
mock.module('react-router-dom', () => ({
  useSearchParams: () => [new URLSearchParams(), () => {}],
  useLocation: () => ({ pathname: '/projects/p1/work', search: '' }),
  useNavigate: () => () => {},
}));
// Surface the editor area's auxiliaryContent only when auxiliaryActive, mirroring
// the real CodeEditorArea's changes slot — this is what makes the diff visible.
const codeEditorAreaMock = () => ({
  CodeEditorArea: ({ auxiliaryActive, auxiliaryContent }: { auxiliaryActive?: boolean; auxiliaryContent?: ReactNode }) => (
    <div data-editor-area>{auxiliaryActive ? <div data-auxiliary-slot>{auxiliaryContent}</div> : <div>editor</div>}</div>
  ),
  EXPLORER_TAB_KEY: 'explorer',
});
mock.module('@/client/lilka/features/code/components/organisms/CodeEditorArea', codeEditorAreaMock);
mock.module('@/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.js', codeEditorAreaMock);
// Render a lightweight ChangesPanel stand-in that reflects the changes it receives.
mock.module('@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel', () => ({
  ChangesPanel: ({ changes }: { changes: Array<{ path: string }> }) => (
    <div data-changes-panel>{changes.length === 0 ? 'no changes' : changes.map((change) => <div key={change.path}>{change.path}</div>)}</div>
  ),
}));
mock.module('@/client/lilka/features/code/contexts/ProjectContext', () => ({
  ProjectProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useProject: () => ({ projectRoot: '/repo', projectRootStatus: 'ready', workspaceBoundaryRoot: '/repo', projectId: 'p1' }),
}));
mock.module('@/client/lilka/features/code/contexts/EditorContext', () => ({
  EditorProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useEditor: () => ({ openFile: () => {}, openTerminal: () => {}, setActiveTab: () => {}, openScratchDocument: () => {} }),
  isFileTab: (tab: { path?: string } | null) => Boolean(tab?.path),
  isTerminalTab: (tab: { terminalId?: string } | null) => Boolean(tab?.terminalId),
  tabKey: (tab: { path?: string; terminalId?: string }) => tab.path ?? tab.terminalId ?? '',
}));
mock.module('@/client/lilka/features/code/components/TerminalSessionLifetimeOwner', () => ({ EditorTerminalSessionLifetimeOwner: () => null }));
mock.module('@/client/lilka/features/code/components/organisms/CodeExplorer', () => ({ CodeExplorer: () => <div>explorer</div> }));
mock.module('@/client/lilka/features/code/components/molecules/CodeExplorerToolbar', () => ({ CodeExplorerToolbarControls: () => <div>tools</div> }));
mock.module('@/client/lilka/features/code/utils/resolveTerminalWorktreePath', () => ({
  resolveCodeExplorerRoot: () => '/repo',
  resolveTerminalWorktreePath: () => '/repo',
  resolveProjectFolderPath: () => '/repo',
}));
mock.module('@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut', () => ({
  resolveWorkSurfaceFromFocus: () => 'files',
  useWorkCtrlTShortcut: () => {},
}));
mock.module('@/client/lilka/features/projects/views/AgencyTasksPanel', () => ({ AgencyTasksPanel: () => <div>tasks</div> }));
mock.module('@/client/lilka/features/projects/views/browser/useWorkBrowserAgentActivity', () => ({ useWorkBrowserAgentActivity: () => {} }));
mock.module('@/client/lilka/features/projects/views/browser/WorkBrowserPanel', () => ({ WorkBrowserPanel: () => <div>browser</div> }));
mock.module('@/client/lilka/features/projects/views/ReviewTerminalPanel', () => ({ ReviewTerminalPanel: () => <div>terminal</div> }));
mock.module('@/client/lilka/features/projects/views/SubagentsPanel', () => ({ SubagentsPanel: () => <div>subagents</div> }));
mock.module('@/client/lilka/features/projects/views/workAuxiliaryNavigation', () => ({ useWorkAuxiliaryNavigation: () => {} }));

const noopQuery = () => ({ data: undefined, isLoading: false, error: null, refetch: () => {} });
mock.module('@/client/lilka/service', () => ({
  trpc: {
    conversationRouter: { queryConversationById: { useQuery: noopQuery } },
    worktreeRouter: {
      listProjectWorktrees: {
        useQuery: () => ({
          data: {
            repositories: [
              {
                repositoryPath: '/repo',
                repositoryRelativePath: '.',
                branches: ['main'],
                worktrees: [{ repositoryPath: '/repo', repositoryRelativePath: '.', worktreePath: '/repo', branch: 'main', isMain: true }],
              },
            ],
            selection: { version: 1, members: [{ repositoryPath: '/repo', repositoryRelativePath: '.', worktreePath: '/repo', branch: 'main' }] },
          },
        }),
      },
      queryWorkspaceChanges: { useQuery: () => ({ data: { changes: changesFixture }, isLoading: false, error: null, refetch: () => {} }) },
    },
    filesystemWatcherRouter: { subscribeFolderChanges: { useSubscription: () => {} } },
  },
  trpcClient: {},
}));

let container: HTMLDivElement;
beforeEach(() => {
  const browser = new Window();
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    HTMLElement: browser.HTMLElement,
    HTMLDivElement: browser.HTMLDivElement,
    SVGElement: browser.SVGElement,
    Node: browser.Node,
    navigator: browser.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => {
  container.remove();
});

it('renders the diff in the right panel when the Changes view is selected', async () => {
  const { createRoot } = await import('react-dom/client');
  const { WorkspaceFilesPanel } = await import('@/client/lilka/features/projects/views/WorkspaceFilesPanel');

  const root = createRoot(container);
  try {
    await act(async () => root.render(<WorkspaceFilesPanel projectId="p1" localFolderPath="/repo" showChangesOption />));

    // The "Changes" segment (Git) is offered in the side-panel toggle.
    const changesToggle = container.querySelector<HTMLButtonElement>('[aria-label="Changes"]');
    expect(changesToggle).not.toBeNull();

    // Initially the diff is not mounted (files view is default).
    expect(container.querySelector('[data-changes-panel]')).toBeNull();

    // Selecting Changes mounts the ChangesPanel fed by queryWorkspaceChanges.
    await act(async () => changesToggle?.click());
    const panel = container.querySelector('[data-changes-panel]');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('src/example.ts');
  } finally {
    await act(async () => root.unmount());
  }
});
