import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';

let scope: any;
let hidden = false;
let focusCleared = false;
let workShowGitTab = true;
mock.module('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/projects/a/work' }),
  useSearchParams: () => [new URLSearchParams(), () => {}],
  useNavigate: () => () => {},
}));
mock.module('@/client/lilka/contexts/WorkspaceChromeContext', () => ({
  useWorkspaceChrome: () => ({
    codeSidebarHidden: hidden,
    workLeftSidebarHidden: false,
    setCodeSidebarHidden: () => {},
    setWorkConversationFocus: (value: boolean) => {
      focusCleared = !value;
    },
  }),
}));
mock.module('@/client/lilka/contexts/WorkspacePreferencesContext', () => ({
  useOptionalWorkspacePreferences: () => ({
    preferences: { workShowGitTab },
  }),
}));
mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({ useActiveProject: () => ({ scope }) }));
mock.module('@/client/lilka/components/shells/WorkspaceShell', () => {
  const Passthrough = ({ children }: { children: ReactNode }) => <div data-workspace-shell>{children}</div>;
  return { WorkspaceShell: Passthrough, WorkspaceShellFrame: Passthrough, WorkspaceShellOrFrame: Passthrough };
});
mock.module('@/client/lilka/features/chat/ChatPage', () => ({
  ChatPage: ({ conversationListPlacement }: any) => <main>Conversa {conversationListPlacement}</main>,
}));
mock.module('@/client/lilka/features/projects/views/ProjectAgenciesPage', () => ({ ProjectAgenciesPage: () => null }));
mock.module('@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut', () => ({ useWorkCtrlTShortcut: () => {} }));
mock.module('@/client/lilka/features/projects/views/WorkspaceChangesView', () => ({ WorkspaceChangesView: () => <span>Revisão Git</span> }));
mock.module('@/client/lilka/features/projects/views/WorkspaceFilesPanel', () => ({
  WorkspaceFilesPanel: ({ showChangesOption, showConversationsOption }: any) => (
    <span>
      Arquivos Terminais {showChangesOption ? 'Diff vazio' : ''} {showConversationsOption ? 'Lista de conversas' : ''}
    </span>
  ),
}));
mock.module('@/client/lilka/features/projects/views/ResizableWorkSidePanel', () => ({
  ResizableWorkSidePanel: ({ children }: { children: ReactNode }) => <aside>{children}</aside>,
}));
mock.module('@/client/lilka/components/molecules/SidebarSlide', () => ({
  SidebarSlide: ({ hidden, children }: { hidden: boolean; children: ReactNode }) => (hidden ? null : <div data-sidebar-slide>{children}</div>),
}));
mock.module('@/client/lilka/components/shells/ContextNav', () => ({ ContextNav: () => <nav>Conversas</nav> }));

it('always shows the unified side panel with the conversations section on the chat surface, collapsing only via the right dock', async () => {
  const browser = new Window();
  class ObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    ResizeObserver: ObserverStub,
    MutationObserver: ObserverStub,
    requestAnimationFrame: (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0),
    cancelAnimationFrame: (id: number) => window.clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { createRoot } = await import('react-dom/client');
  const { ProjectWorkPage } = await import('@/client/lilka/features/projects/views/ProjectWorkPage');
  const container = document.createElement('div');
  const root = createRoot(container);
  const render = async (kind: string, git: boolean, folder = '/project') => {
    scope = { projectId: kind, project: { workspaceKind: kind, gitRepositories: git ? [{}] : [], localFolderPath: folder }, linkedAgencies: [] };
    await act(async () => root.render(<ProjectWorkPage />));
  };
  try {
    // Chat surface, no Git: the unified panel hosts the conversations section
    // (chat list portals into it) and the legacy left sidebar placement is gone.
    await render('project', false);
    expect(container.textContent).toContain('Arquivos Terminais');
    expect(container.textContent).toContain('Lista de conversas');
    expect(container.textContent).toContain('Conversa external');
    expect(focusCleared).toBe(true);
    expect(container.querySelector('[data-conversation-focus]')?.getAttribute('data-conversation-focus')).toBe('false');
    // Chat surface with Git: still the conversations-first unified panel — the
    // dedicated Changes view is not the default anymore for the chat surface.
    await render('project', true);
    expect(container.textContent).toContain('Lista de conversas');
    expect(container.textContent).toContain('Diff vazio');
    expect(container.textContent).not.toContain('Revisão Git');
    // Appearance Git tab disabled hides the diff tab even on Git projects.
    workShowGitTab = false;
    await render('project', true);
    expect(container.textContent).not.toContain('Diff vazio');
    workShowGitTab = true;
    // Collapsing the right dock (codeSidebarHidden) removes the whole panel.
    hidden = true;
    await render('project', false);
    expect(container.querySelector('aside')).toBeNull();
    hidden = false;
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
