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
    const bottomBar = read('src/client/lilka/layouts/AppBottomBar/bottomBarToggles.tsx');
    expect(work).not.toContain('id: "changes"');
    expect(work).toContain('<WorkspaceChangesView');
    expect(work).toContain('const changesVisible = !codeSidebarHidden && !isHomeProject && hasGitRepositories');
    expect(work).toContain('const filesVisible = !codeSidebarHidden && !changesVisible');
    expectLabel(reviewWorkspace, 'Workspace review');
    expect(reviewWorkspace).toContain('<ReviewPanelViewToggle');
    expectLabel(reviewToggle, 'Side panel view');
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
    expect(reviewWorkspace).not.toContain('refetchInterval: 10_000');
    expect(reviewWorkspace).not.toContain('refetchInterval: 15_000');
    expect(reviewWorkspace).toContain('filesystemWatcherRouter.subscribeFolderChanges.useSubscription');
    expect(bottomBar).toContain("activeTab === 'work'");
    expectLabel(bottomBar, 'Show files and terminals');
    expect(bottomBar).toContain('setCodeSidebarHidden(!codeSidebarHidden)');
    expect(work).toContain('{changesVisible ?');
    expect(work).not.toContain('setCodeSidebarHidden(true)');
    expect(work).toContain('filesVisible ?');
    expect(work).toContain('<WorkspaceFilesPanel');
    expect(read('src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx')).toContain('<ReviewPanelViewToggle');
    expect(work).toContain('showChangesOption={!isHomeProject}');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('resolveCodeExplorerRoot');
    expect(read('src/client/lilka/features/projects/views/WorkspaceFilesPanel.tsx')).toContain('resolveCodeExplorerRoot');
    expect(read('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx')).toContain('hideExplorerTab');
    expect(read('src/client/lilka/features/projects/views/ReviewTerminalPanel.tsx')).toContain('editorTabStyle');
    expect(read('src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx')).toContain('editorTabStyle');
    expect(reviewToggle).toContain('onNavigateToFilesRoot');
    expect(reviewToggle).not.toContain('filesSlotWrapStyle');
    expect(reviewToggle).toContain("'subagents'");
    expect(reviewToggle).toContain('name="Agents"');
    expect(reviewToggle).toContain('expandToFill');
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
    expect(page).toContain("const AGENCIES_LIST_WIDTH_KEY = 'lilka:broker:agenciesListWidth'");
    expectLabel(page, 'Resize agency list and workflow');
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
    expect(page.indexOf('selected.agency.workflow')).toBeLessThan(page.indexOf('<AgencyTaskHistoryModal'));
    expect(modal).toContain('inlineOverlayStyle');
    expect(modal).toContain("position: 'absolute'");
  });
});
