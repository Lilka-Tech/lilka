import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('simple worktree UI contract', () => {
  it('keeps Changes as a shared Work side panel with bottom toolbar controls', () => {
    const work = read('src/client/lilka/features/projects/views/ProjectWorkPage.tsx');
    const reviewWorkspace = read('src/client/lilka/features/projects/views/WorkspaceChangesView.tsx');
    const reviewToggle = read('src/client/lilka/features/projects/views/ReviewPanelViewToggle.tsx');
    const changesBar = read('src/client/lilka/features/projects/views/WorkspaceChangesBar.tsx');
    const chat = read('src/client/lilka/features/chat/ChatPage.tsx');
    const composer = read('src/client/lilka/features/chat/components/ChatComposer/ChatComposer.tsx');
    const taskDetail = read('src/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory.tsx');
    const bottomBar = read('src/client/lilka/layouts/AppBottomBar/bottomBarToggles.tsx');
    expect(work).not.toContain('id: "changes"');
    expect(work).toContain('<WorkspaceChangesView');
    expect(work).toContain('showGitReviewPanel');
    expect(work).toContain('showHomeFilesPanel');
    expect(reviewWorkspace).toContain('aria-label="Revisão do workspace"');
    expect(reviewWorkspace).toContain('<ReviewPanelViewToggle');
    expect(reviewToggle).toContain('aria-label="Visualização do painel lateral"');
    expect(changesBar).toContain('trailingToolbar');
    expect(read('src/client/lilka/features/projects/views/ReviewTerminalPanel.tsx')).toContain('workspaceActive');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('permanentExplorerTab');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('ReviewTerminalPanel');
    expect(reviewWorkspace).not.toContain('>Alterações não comitadas<');
    expect(reviewWorkspace).toContain('repositories.length > 1');
    expect(taskDetail).not.toContain('ChangesPanel');
    expect(taskDetail).not.toContain('Alterações não comitadas');
    expect(chat).toContain("kind: 'review-comment'");
    expect(chat).toContain('lilka:work:add-review-to-chat');
    expect(composer).toContain('ReviewCommentAttachment');
    expect(composer).toContain('<ComposerAttachmentChip');
    expect(reviewWorkspace).not.toContain('Integrar agora');
    expect(reviewWorkspace).toContain('refetchInterval: 10_000');
    expect(bottomBar).toContain("activeTab === 'work'");
    expect(work).toContain('showGitReviewPanel && !codeSidebarHidden && (!isHomeProject || codeSidebarTab === \'changes\')');
    expect(work).toContain('if (!hasGitRepositories && !isHomeProject) setCodeSidebarHidden(true)');
    expect(work).toContain("codeSidebarTab === 'files'");
    expect(work).toContain('<WorkspaceFilesPanel');
    expect(read('src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx')).toContain('<ReviewPanelViewToggle');
    expect(read('src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx')).toContain('showChangesOption={false}');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('resolveCodeExplorerRoot');
    expect(read('src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx')).toContain('resolveCodeExplorerRoot');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('hideExplorerTab');
    expect(read('src/client/lilka/features/projects/views/ReviewTerminalPanel.tsx')).toContain('EDITOR_TAB_WIDTH');
    expect(read('src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx')).toContain('EDITOR_TAB_WIDTH');
    expect(reviewToggle).toContain('onNavigateToFilesRoot');
    expect(reviewToggle).toContain('filesGroupStyle');
    expect(reviewToggle).toContain('expandToFill');
    expect(reviewWorkspace).toContain('filesToolbarPortalTarget');
    expect(reviewWorkspace).toContain('filesToolbarSlotRef');
    expect(bottomBar).toContain("setCodeSidebarTab('changes')");
    expect(bottomBar).toContain("setCodeSidebarTab('files')");
    expect(bottomBar).toContain("label={changesOpen ? 'Ocultar alterações' : 'Mostrar alterações'}");
    expect(bottomBar).toContain("label={filesOpen ? 'Ocultar arquivos' : 'Mostrar arquivos'}");
    expect(bottomBar).toContain('hasGitRepositories ? (');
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
    expect(chat).toContain('Branch base');
    expect(chat).toContain('selectedRepository.branches');
    expect(chat).toContain('aria-label="Repositório da nova worktree"');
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

  it('opens agency task history inline inside the workflow section', () => {
    const page = read('src/client/lilka/features/projects/views/ProjectAgenciesPage.tsx');
    const modal = read('src/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.tsx');
    expect(page).toContain('inline');
    expect(page.indexOf('aria-label="Workflow da agência selecionada"')).toBeLessThan(page.indexOf('<AgencyTaskHistoryModal'));
    expect(modal).toContain('inlineOverlayStyle');
    expect(modal).toContain("position: 'absolute'");
  });
});
