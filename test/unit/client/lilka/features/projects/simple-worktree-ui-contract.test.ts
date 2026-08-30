import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('simple worktree UI contract', () => {
  it('keeps Changes as a shared Broker side panel, outside Cowork', () => {
    const broker = read('src/client/lilka/features/projects/views/ProjectBrokerPage.tsx');
    const cowork = read('src/client/lilka/features/projects/views/ProjectCodePage.tsx');
    const chat = read('src/client/lilka/features/chat/ChatPage.tsx');
    const composer = read('src/client/lilka/features/chat/components/ChatComposer/ChatComposer.tsx');
    const taskDetail = read('src/client/lilka/features/task-workflow/components/TaskExecutionHistory/TaskExecutionHistory.tsx');
    const bottomBar = read('src/client/lilka/layouts/AppBottomBar/bottomBarToggles.tsx');
    expect(broker).not.toContain('id: "changes"');
    expect(broker).toContain('<WorkspaceChangesView');
    expect(broker).toContain("!codeSidebarHidden && codeSidebarTab === 'changes'");
    expect(cowork).toContain('aria-label="Revisão do workspace"');
    expect(cowork).toContain('showHeader={false}');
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
    expect(bottomBar).toContain("setCodeSidebarTab('changes')");
    expect(bottomBar).toContain("label={changesOpen ? 'Ocultar alterações' : 'Mostrar alterações'}");
  });

  it('offers a compact branch-based worktree choice for chats while preserving task choices', () => {
    const chat = read('src/client/lilka/features/chat/ChatPage.tsx');
    const task = read('src/client/lilka/features/task-workflow/components/AgencyTaskCreateForm/AgencyTaskCreateForm.tsx');
    const composer = read('src/client/lilka/features/chat/components/ChatComposer/ChatComposer.tsx');
    expect(chat).not.toContain('Onde executar este chat');
    expect(chat).toContain('Workspace');
    expect(chat).toContain('Trabalhar em workspace');
    expect(chat).toContain('chatUseWorkspace');
    expect(chat).not.toContain('checkout principal');
    expect(chat).toContain('Base da worktree:');
    expect(chat).toContain('selectedRepository?.branches');
    expect(chat).toContain('aria-label="Repositório Git"');
    expect(chat).toContain('__new__:');
    expect(composer).toContain('{workspaceControl && <div');
    expect(composer.indexOf('{workspaceControl && <div')).toBeLessThan(composer.indexOf('<AttachmentPicker'));
    expect(task).toContain('Onde executar esta task');
    expect(task).toContain('Nova worktree + branch');
    expect(task).toContain('__new__:');
  });
});
