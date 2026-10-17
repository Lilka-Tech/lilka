import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { en } from '@/client/lilka/i18n/en';

const expectLabel = (source: string, label: string) => {
  const keys = Object.entries(en)
    .filter(([, value]) => value === label)
    .map(([key]) => key);
  expect(keys.some((key) => source.includes(key)) || source.includes(label)).toBe(true);
};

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
    const titlebar = read('src/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar.tsx');
    expect(work).not.toContain('id: "changes"');
    expect(work).toContain('<WorkspaceChangesView');
    expect(work).toContain('const changesVisible = !codeSidebarHidden && showChangesOption');
    expect(work).toContain('const rightPanelVisible = !codeSidebarHidden');
    expectLabel(reviewWorkspace, 'Workspace review');
    expect(reviewWorkspace).toContain('<ReviewPanelViewToggle');
    expectLabel(reviewToggle, 'Side panel view');
    expect(changesBar).toContain('trailingToolbar');
    expect(read('src/client/lilka/features/projects/views/ReviewTerminalPanel.tsx')).toContain('workspaceActive');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('permanentExplorerTab');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('ReviewTerminalPanel');
    expect(reviewWorkspace).not.toContain('>Alterações não comitadas<');
    expect(reviewWorkspace).not.toContain('WorkspaceChangesBar');
    expect(titlebar).not.toContain('WorkspaceChangesBar');
    expect(taskDetail).not.toContain('ChangesPanel');
    expect(taskDetail).not.toContain('Alterações não comitadas');
    expect(chat).toContain("kind: 'review-comment'");
    expect(chat).toContain('lilka:work:add-review-to-chat');
    expect(composer).toContain('ReviewCommentAttachment');
    expect(composer).toContain('<ComposerAttachmentChip');
    expect(reviewWorkspace).not.toContain('Integrar agora');
    expect(reviewWorkspace).not.toContain('refetchInterval: 10_000');
    expect(reviewWorkspace).not.toContain('refetchInterval: 15_000');
    expect(reviewWorkspace).toContain('filesystemWatcherRouter.subscribeFolderChanges.useSubscription');
    expectLabel(titlebar, 'Show files and terminals');
    expect(titlebar).toContain('ProjectWorktreeSwitcher');
    expect(titlebar).toContain('projectHasGitWorkspace');
    expect(titlebar).toContain('toggleCodeSidebarHidden');
    expect(work).toContain('changesVisible ? (');
    expect(work).not.toContain('setCodeSidebarHidden(true)');
    expect(work).toContain('hidden={!rightPanelVisible}');
    expect(work).toContain('<WorkspaceFilesPanel');
    expect(read('src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx')).toContain('<ReviewPanelViewToggle');
    expect(work).toContain('showChangesOption={showChangesOption}');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('resolveCodeExplorerRoot');
    expect(read('src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx')).toContain('resolveCodeExplorerRoot');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('hideExplorerTab');
    expect(read('src/client/lilka/features/projects/views/ReviewTerminalPanel.tsx')).toContain('editorTabStyle');
    expect(read('src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx')).toContain('editorTabStyle');
    expect(reviewToggle).toContain('onNavigateToFilesRoot');
    expect(reviewToggle).not.toContain('filesSlotWrapStyle');
    expect(reviewToggle).toContain("'subagents'");
    expect(reviewToggle).toContain("'browser'");
    expect(reviewToggle).toContain('icon="Web"');
    expect(read('src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx')).toContain('WorkBrowserPanel');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('WorkBrowserPanel');
    expect(reviewToggle).toContain('expandToFill');
    expect(reviewToggle).toContain('setTerminalHostEl');
    expect(reviewToggle).not.toContain('setChangesHostEl');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain("auxiliaryView === 'files' ? 'files' : null");
    expect(read('src/client/lilka/features/projects/views/ProjectWorkPage.tsx')).toContain('hasGitRepositories');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('borderTop');
  });

  it('offers worktree selection directly in the new-conversation button and a simple isolation toggle for tasks', () => {
    const chat = read('src/client/lilka/features/chat/ChatPage.tsx');
    const task = read('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx');
    const composer = read('src/client/lilka/features/chat/components/ChatComposer/ChatComposer.tsx');
    expect(chat).not.toContain('Onde executar este chat');
    expect(chat).toContain('Workspace');
    expect(chat).toContain('NewChatWorktreeBasePicker');
    expect(chat).toContain('chatUseWorkspace');
    expect(chat).toContain('projectScope && (chatWorktrees.data?.repositories.length ?? 0) > 0');
    expect(chat).not.toContain('checkout principal');
    expectLabel(chat, 'Base branch');
    expect(chat).toContain('selectedRepository.branches');
    expectLabel(chat, 'Repository for the new worktree');
    expect(chat).toContain('__new__:');
    expect(composer).toContain('{workspaceControl && <div');
    expect(composer.indexOf('{workspaceControl && <div')).toBeLessThan(composer.indexOf('<AttachmentPicker'));
    expect(chat).toContain('handleStartAgentDraftInWorktree');
    expectLabel(chat, 'Base branch');
    expectLabel(read('src/client/lilka/features/chat/components/ChatSidebar/ChatSidebar.tsx'), 'Create in worktree');
    expectLabel(task, 'Separate worktree');
    expectLabel(task, 'Advanced · edit bases');
    expect(task).toContain('__new__:');
  });

  it('renders only the lightweight DAG monitor in the Work center for the agencies section', () => {
    const work = read('src/client/lilka/features/projects/views/ProjectWorkPage.tsx');
    // The eye navigates to view=agencies; the center must mount the self-contained
    // DAG monitor — NOT the full ProjectAgenciesPage (whose shell + sidebar +
    // width-sync effects break the chat layout and the shared sidebar width).
    expect(work).toContain("activeSection === 'agencies'");
    expect(work).toContain('<AgencyKanbanMonitorPane');
    expect(work).not.toContain('<ProjectAgenciesPage');
  });

  it('does not paint the dot-grid pattern on the agency DAG canvas', () => {
    const dag = read('src/client/lilka/features/console/views/AgenciesView/DagView/AgencyDagView.tsx');
    // The faint "bolinhas" dot grid behind the workflow was removed.
    expect(dag).not.toContain('radial-gradient(circle at 1px 1px');
    expect(dag).not.toContain("backgroundSize: '18px 18px'");
  });

  it('keeps task creation agency-aware and opens it from the operational workflow', () => {
    const page = read('src/client/lilka/features/projects/views/ProjectAgenciesPage.tsx');
    const monitor = read('src/client/lilka/features/projects/components/AgencyKanbanMonitorPane/AgencyKanbanMonitorPane.tsx');
    const task = read('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx');
    expect(page).not.toContain('Criar task com');
    expectLabel(page, 'Selected agency workflow');
    expect(page).toContain('<AgencyKanbanMonitorPane');
    expect(page).not.toContain('Ver monitoramento');
    expect(monitor).toContain('aria-controls="agency-task-create-surface"');
    expectLabel(monitor, 'Close task creation');
    expect(monitor).toContain('<BackgroundCanvas />');
    expect(monitor).toContain('sidebarDock');
    expectLabel(task, 'Configure execution and attachments');
    expect(task).not.toContain('createPortal');
    expect(task).not.toContain('aria-haspopup="dialog"');
    expect(task.indexOf('configure.execution.and.attachments')).toBeLessThan(task.indexOf('separate.worktree'));
  });

  it('makes the agency list and workflow split resizable and persistent', () => {
    const page = read('src/client/lilka/features/projects/views/ProjectAgenciesPage.tsx');
    const resourceExplorer = read('src/client/lilka/components/shells/ResourceExplorer.tsx');
    expect(page).toContain('sidebarWidths[mode]');
    expectLabel(page, 'Resize agency list and workflow');
    expect(page).toContain('onPointerDown={startAgenciesResize}');
    expect(page).toContain('onKeyDown={resizeAgenciesWithKeyboard}');
    expect(page).toContain('setSidebarWidth(mode, agenciesListWidth)');
    expect(page).toContain('minWidth: leftSidebarHidden ? 0 : TASK_FORM_MIN_WIDTH');
    expect(page).toContain("overflowX: 'hidden'");
    expect(page).not.toContain('gridTemplateColumns');
    expect(resourceExplorer).toContain("boxSizing: 'border-box'");
    expect(resourceExplorer).toContain('minWidth: 0');
  });

  it('opens agency task history inline inside the workflow section', () => {
    const page = read('src/client/lilka/features/projects/views/ProjectAgenciesPage.tsx');
    const modal = read('src/client/lilka/features/projects/components/AgencyTaskHistoryModal/AgencyTaskHistoryModal.tsx');
    expect(page).toContain('inline');
    expect(page.indexOf('selected.agency.workflow')).toBeLessThan(page.indexOf('<AgencyTaskHistoryModal'));
    expect(modal).toContain('inlineOverlayStyle');
    expect(modal).toContain("position: 'absolute'");
  });
});
