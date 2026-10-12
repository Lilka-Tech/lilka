import { expect, it, mock } from 'bun:test';
import { Window } from 'happy-dom';
import { act, type ReactNode } from 'react';

let scope: any;
let hidden = false;
let focusCleared = false;
mock.module('react-router-dom', () => ({ useLocation: () => ({ pathname: '/projects/a/work' }), useSearchParams: () => [new URLSearchParams(), () => {}] }));
mock.module('@/client/lilka/contexts/WorkspaceChromeContext', () => ({
  useWorkspaceChrome: () => ({
    codeSidebarHidden: hidden,
    setWorkConversationFocus: (value: boolean) => {
      focusCleared = !value;
    },
  }),
}));
mock.module('@/client/lilka/features/projects/contexts/ActiveProjectContext', () => ({ useActiveProject: () => ({ scope }) }));
mock.module('@/client/lilka/features/chat/ChatPage', () => ({ ChatPage: () => <main>Conversa</main> }));
mock.module('@/client/lilka/features/projects/views/ProjectAgenciesPage', () => ({ ProjectAgenciesPage: () => null }));
mock.module('@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut', () => ({ useWorkCtrlTShortcut: () => {} }));
mock.module('@/client/lilka/features/projects/views/WorkspaceChangesView', () => ({ WorkspaceChangesView: () => <span>Revisão Git</span> }));
mock.module('@/client/lilka/features/projects/views/WorkspaceFilesPanel', () => ({
  WorkspaceFilesPanel: ({ showChangesOption }: any) => <span>Arquivos Terminais {showChangesOption ? 'Diff vazio' : ''}</span>,
}));
mock.module('@/client/lilka/features/projects/views/ResizableWorkSidePanel', () => ({
  ResizableWorkSidePanel: ({ children }: { children: ReactNode }) => <aside>{children}</aside>,
}));
mock.module('@/client/lilka/components/shells/ContextNav', () => ({ ContextNav: () => <nav>Conversas</nav> }));

it('keeps project panels available without Git and limits only Home diff, clearing legacy focus', async () => {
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
    await render('project', false);
    expect(container.textContent).toContain('Arquivos Terminais');
    expect(container.textContent).not.toContain('Diff');
    expect(focusCleared).toBe(true);
    expect(container.querySelector('[data-conversation-focus]')?.getAttribute('data-conversation-focus')).toBe('false');
    expect(container.textContent).not.toContain('Foco na conversa');
    expect(container.querySelector('.lk-work-layout__focus-bar')).toBeNull();
    await render('home', true);
    expect(container.textContent).toContain('Arquivos Terminais');
    expect(container.textContent).not.toContain('Diff');
    expect(container.textContent).not.toContain('Revisão Git');
    await render('project', true);
    expect(container.textContent).toContain('Revisão Git');
    await render('project', false, '');
    expect(container.textContent).toContain('Configure the local folder');
    hidden = true;
    await render('project', false);
    expect(container.querySelector('aside')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
  }
});
