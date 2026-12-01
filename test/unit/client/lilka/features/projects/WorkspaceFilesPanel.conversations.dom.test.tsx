import { afterEach, beforeEach, expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode, useEffect } from 'react';

// --- Heavy dependency stubs ----------------------------------------------
let routeParams = new URLSearchParams();
const updateRouteParams = mock((next: URLSearchParams) => {
  routeParams = next;
});
mock.module('react-router-dom', () => ({ useSearchParams: () => [routeParams, updateRouteParams], useNavigate: () => () => {} }));
mock.module('@/client/lilka/features/chat/sideChatTargets', () => ({ registerSideChatPanelActivator: () => {} }));
mock.module('@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel', () => ({ ChangesPanel: () => <div>changes</div> }));
mock.module('@/client/lilka/features/code/contexts/ProjectContext', () => ({
  ProjectProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useProject: () => ({ projectRoot: '/p', projectRootStatus: 'ready', workspaceBoundaryRoot: '/p', projectId: 'p1' }),
}));
mock.module('@/client/lilka/features/code/contexts/EditorContext', () => ({
  EditorProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useEditor: () => ({ openFile: () => {}, openTerminal: () => {}, setActiveTab: () => {}, openScratchDocument: () => {} }),
}));
mock.module('@/client/lilka/features/code/components/TerminalSessionLifetimeOwner', () => ({ EditorTerminalSessionLifetimeOwner: () => null }));
mock.module('@/client/lilka/features/code/components/organisms/CodeEditorArea', () => ({
  CodeEditorArea: () => <div>editor</div>,
  EXPLORER_TAB_KEY: 'explorer',
}));
mock.module('@/client/lilka/features/code/components/organisms/CodeExplorer', () => ({ CodeExplorer: () => <div>explorer</div> }));
mock.module('@/client/lilka/features/code/components/molecules/CodeExplorerToolbar', () => ({ CodeExplorerToolbarControls: () => <div>tools</div> }));
mock.module('@/client/lilka/features/code/utils/resolveTerminalWorktreePath', () => ({ resolveCodeExplorerRoot: () => '/p' }));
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
const noopQuery = () => ({ data: undefined, isLoading: false, error: null });
mock.module('@/client/lilka/service', () => ({
  trpc: {
    conversationRouter: { queryConversationById: { useQuery: noopQuery } },
    worktreeRouter: { listProjectWorktrees: { useQuery: () => ({ data: { repositories: [] } }) }, queryWorkspaceChanges: { useQuery: noopQuery } },
    filesystemWatcherRouter: { subscribeFolderChanges: { useSubscription: () => {} } },
  },
  trpcClient: {},
}));

let container: HTMLDivElement;
beforeEach(() => {
  routeParams = new URLSearchParams();
  updateRouteParams.mockClear();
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

it('hosts the chat conversation list as the conversations section inside the "Side panel view" group', async () => {
  const { createRoot } = await import('react-dom/client');
  const { WorkspaceFilesPanel } = await import('@/client/lilka/features/projects/views/WorkspaceFilesPanel');
  const { WorkConversationIndexHostProvider, useWorkConversationIndexHost } = await import(
    '@/client/lilka/features/projects/views/workConversationIndexHostContext'
  );

  // A ChatPage-like consumer that portals a marker into the host element the
  // panel publishes — proving the list lives INSIDE the panel's section.
  function FakeChatList() {
    const host = useWorkConversationIndexHost();
    const el = host?.hostEl ?? null;
    // Append a marker node directly to the published host to assert placement
    // without pulling the full ChatPage tree into the test.
    useEffect(() => {
      if (!el) return;
      const marker = document.createElement('span');
      marker.textContent = 'CHAT_LIST_MARKER';
      el.appendChild(marker);
      return () => marker.remove();
    }, [el]);
    return null;
  }

  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        <WorkConversationIndexHostProvider>
          <WorkspaceFilesPanel projectId="p1" localFolderPath="/p" showConversationsOption />
          <FakeChatList />
        </WorkConversationIndexHostProvider>,
      ),
    );

    // The "Side panel view" group exists (projects.side.panel.view.f35076).
    const group = container.querySelector('[role="group"][aria-label="Side panel view"]');
    expect(group).not.toBeNull();

    // The conversations segment ("Threads") is present in the toggle.
    expect(container.querySelector('[aria-label="Threads"]')).not.toBeNull();

    // The conversations section host is a nav landmark inside the panel.
    const host = container.querySelector('nav[data-chat-conversation-index][aria-label="Threads"]');
    expect(host).not.toBeNull();

    // The chat list is portaled INTO that section host — i.e. the list lives
    // inside the "Side panel view" panel, not a separate sidebar.
    expect(host?.textContent).toContain('CHAT_LIST_MARKER');

    // Conversations is the default section → it is displayed (flex), not hidden.
    expect((host as HTMLElement).style.display).toBe('flex');
  } finally {
    await act(async () => root.unmount());
  }
});

it('closes the central agency inspection when leaving the agencies list', async () => {
  routeParams = new URLSearchParams('view=agencies&agency=a1&task=t1&conversation=c1');
  const { createRoot } = await import('react-dom/client');
  const { WorkspaceFilesPanel } = await import('@/client/lilka/features/projects/views/WorkspaceFilesPanel');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<WorkspaceFilesPanel projectId="p1" localFolderPath="/p" showConversationsOption />));
    expect(container.textContent).toContain('tasks');
    const threads = container.querySelector<HTMLButtonElement>('button[aria-label="Threads"]');
    expect(threads).not.toBeNull();
    await act(async () => threads?.click());
    expect(updateRouteParams).toHaveBeenCalledTimes(1);
    expect(routeParams.has('view')).toBe(false);
    expect(routeParams.has('agency')).toBe(false);
    expect(routeParams.has('task')).toBe(false);
    expect(routeParams.get('conversation')).toBe('c1');
    expect(container.textContent).not.toContain('tasks');
  } finally {
    await act(async () => root.unmount());
  }
});
