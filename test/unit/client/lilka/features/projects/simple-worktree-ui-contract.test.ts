import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('simple worktree UI contract', () => {
  it('keeps Changes as a shared Broker side panel, outside Cowork', () => {
    const broker = read('src/client/lilka/features/projects/views/ProjectBrokerPage.tsx');
    const cowork = read('src/client/lilka/features/projects/views/ProjectCodePage.tsx');
    const reviewWorkspace = read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx');
    const chat = read('src/client/lilka/features/chat/ChatPage.tsx');
    const composer = read('src/client/lilka/features/chat/components/ChatComposer/ChatComposer.tsx');
    const taskDetail = read('src/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory.tsx');
    const bottomBar = read('src/client/lilka/layouts/AppBottomBar/bottomBarToggles.tsx');
    expect(broker).not.toContain('id: "changes"');
    expect(broker).toContain('<WorkspaceChangesView');
    expect(broker).toContain("!codeSidebarHidden && codeSidebarTab === 'changes'");
    expect(cowork).toContain('aria-label="Revisão do workspace"');
    expect(reviewWorkspace).toContain('showHeader={false}');
    expect(cowork).not.toContain('>Alterações não comitadas<');
    expect(cowork).toContain('repositories.length > 1');
    expect(cowork).not.toContain('changesMounted ? <WorkspaceChangesView');
    expect(cowork).not.toContain('WorkspaceChangeWatcher');
    expect(taskDetail).not.toContain('ChangesPanel');
    expect(taskDetail).not.toContain('Alterações não comitadas');
    expect(chat).toContain("kind: 'review-comment'");
    expect(composer).toContain('ReviewCommentAttachment');
    expect(composer).toContain('<ComposerAttachmentChip');
    expect(cowork).not.toContain('Integrar agora');
    expect(cowork).toContain('refetchInterval: 10_000');
    expect(bottomBar).toContain("activeTab === 'broker'");
    expect(broker).toContain('hasGitRepositories && !codeSidebarHidden');
    expect(broker).toContain('if (scope && !hasGitRepositories) setCodeSidebarHidden(true)');
    expect(bottomBar).toContain("setCodeSidebarTab('changes')");
    expect(bottomBar).toContain("label={changesOpen ? 'Ocultar alterações' : 'Mostrar alterações'}");
  });

  it('offers worktree selection directly in the new-conversation button and a simple isolation toggle for tasks', () => {
    const chat = read('src/client/lilka/features/chat/ChatPage.tsx');
    const task = read('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx');
    const composer = read('src/client/lilka/features/chat/components/ChatComposer/ChatComposer.tsx');
    expect(chat).not.toContain('Onde executar este chat');
    expect(chat).toContain('Workspace');
    expect(chat).toContain('NewChatWorktreeBasePicker');
    expect(chat).toContain('chatUseWorkspace');
    expect(chat).not.toContain('checkout principal');
    expect(chat).toContain('Base da worktree:');
    expect(chat).toContain('selectedRepository?.branches');
    expect(chat).toContain('aria-label="Repositório Git"');
    expect(chat).toContain('__new__:');
    expect(composer).toContain('{workspaceControl && <div');
    expect(composer.indexOf('{workspaceControl && <div')).toBeLessThan(composer.indexOf('<AttachmentPicker'));
    expect(chat).toContain('handleStartAgentDraftInWorktree');
    expect(chat).toContain('Branch base');
    expect(read('src/client/lilka/features/chat/components/ChatSidebar/ChatSidebar.tsx')).toContain('Criar em worktree');
    expect(task).toContain('Worktree separada');
    expect(task).toContain('Avançado · editar bases');
    expect(task).toContain('__new__:');
  });

  it('keeps task creation agency-aware and opens it from the operational workflow', () => {
    const page = read('src/client/lilka/features/projects/views/ProjectAgenciesPage.tsx');
    const monitor = read('src/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.tsx');
    const task = read('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx');
    expect(page).not.toContain('Criar task com');
    expect(page).toContain('aria-label="Workflow da agência selecionada"');
    expect(page).toContain('<AgencyKanbanMonitorPane');
    expect(page).not.toContain('Ver monitoramento');
    expect(monitor).toContain('aria-controls="agency-task-create-surface"');
    expect(monitor).toContain('aria-label="Fechar criação de task"');
    expect(monitor).toContain('<BackgroundCanvas />');
    expect(monitor).toContain('sidebarDock');
    expect(task).toContain('aria-label="Configurar execução e anexos"');
    expect(task).not.toContain('createPortal');
    expect(task).not.toContain('aria-haspopup="dialog"');
    expect(task.indexOf('aria-label="Configurar execução e anexos"')).toBeLessThan(task.indexOf('<span>Worktree separada</span>'));
  });

  it('makes the agency list and workflow split resizable and persistent', () => {
    const page = read('src/client/lilka/features/projects/views/ProjectAgenciesPage.tsx');
    const resourceExplorer = read('src/client/lilka/components/shells/ResourceExplorer.tsx');
    expect(page).toContain("const AGENCIES_LIST_WIDTH_KEY = 'lilka:broker:agenciesListWidth'");
    expect(page).toContain('aria-label="Redimensionar lista de agências e workflow"');
    expect(page).toContain('onPointerDown={startAgenciesResize}');
    expect(page).toContain('onKeyDown={resizeAgenciesWithKeyboard}');
    expect(page).toContain('localStorage.setItem(AGENCIES_LIST_WIDTH_KEY');
    expect(page).toContain('minWidth: agenciesSidebarHidden ? 0 : TASK_FORM_MIN_WIDTH');
    expect(page).toContain("overflowX: 'hidden'");
    expect(page).not.toContain('gridTemplateColumns');
    expect(resourceExplorer).toContain("boxSizing: 'border-box'");
    expect(resourceExplorer).toContain('minWidth: 0');
  });

  it('blocks Cowork workspace changes for every editor and explorer write path', () => {
    const editor = read('src/client/lilka/features/code/contexts/EditorContext.tsx');
    const cowork = read('src/client/lilka/features/projects/views/ProjectCodePage.tsx');
    const codeEditor = read('src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx');
    const documentViewer = read('src/client/lilka/features/code/components/organisms/DocumentViewerHost/DocumentViewerHost.tsx');
    const explorer = read('src/client/lilka/features/code/components/organisms/CodeExplorer/CodeExplorer.tsx');
    const fileActions = read('src/client/lilka/features/workspace-files/hooks/useWorkspaceFileActions.ts');
    const switcher = read('src/client/lilka/features/projects/components/CoworkWorkspaceSwitcher/CoworkWorkspaceSwitcher.tsx');
    expect(editor).toContain('pendingWrites');
    expect(editor).toContain('beginWrite');
    expect(switcher).toContain('disabled={isWriting || setWorkspace.isPending}');
    expect(cowork).toContain('workspaceSidebarHeader={<CoworkWorkspaceSwitcher');
    expect(cowork.indexOf('workspaceSidebarHeader={<CoworkWorkspaceSwitcher')).toBeGreaterThan(cowork.indexOf('<CodePageContent'));
    expect(read('src/client/lilka/features/code/components/organisms/CodeWorkspaceSidebar/CodeWorkspaceSidebar.tsx')).toContain('{header}');
    expect(codeEditor).toContain('const endWrite = beginWrite()');
    expect(documentViewer.match(/const endWrite = beginWrite\(\)/g)?.length).toBe(2);
    expect(explorer).toContain('beginWrite,');
    expect(fileActions).toContain('options.beginWrite?.()');
  });
});
