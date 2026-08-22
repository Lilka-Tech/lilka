import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (relativePath: string) => readFileSync(join(process.cwd(), relativePath), 'utf-8');

describe('Cowork review fixes — wiring map', () => {
  it('P1 deep link: ProjectCodePage hydrates URL state synchronously and passes scopeId', () => {
    const page = read('src/client/lilka/features/projects/views/ProjectCodePage.tsx');
    expect(page).toContain("import { readCoworkDeepLink } from '@/client/lilka/features/code/utils/coworkDeepLink'");
    expect(page).toContain('useState<CoworkCategory>(() => readCoworkDeepLink(searchParams).category)');
    expect(page).toContain('initialActiveScopeId={readCoworkDeepLink(searchParams).scopeId}');
  });

  it('P1 deep link: CoworkWorkspaceContext skips reset on first session key', () => {
    const context = read('src/client/lilka/features/code/contexts/CoworkWorkspaceContext.tsx');
    expect(context).toContain('buildCoworkWorkspaceSessionKey');
    expect(context).toContain('coworkWorkspaceSessionShouldReset');
    expect(context).toContain('if (initialActiveScopeId) setActiveScopeIdState(initialActiveScopeId)');
  });

  it('P1 non-Monaco viewers: DocumentViewerHost reads from resolveFilesystemPath', () => {
    const editor = read('src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx');
    expect(editor).toContain('path={resolveFilesystemPath(activeFilePath)}');
    expect(editor).toContain('key={`${activeFilePath}:${resolveFilesystemPath(activeFilePath)}`}');
  });

  it('P1 pendingFeedback: review comment removal is scoped per scopeId', () => {
    const hook = read('src/client/lilka/features/code/hooks/useCoworkChangeReview.ts');
    expect(hook).toContain("import { reviewCommentsForScope } from '@/client/lilka/features/code/utils/coworkReviewComments'");
    expect(hook).toContain('updatePendingFeedback(scopeId, reviewCommentsForScope(next, scopeId))');
    expect(hook).toContain('cowork.setDraftAttachments((prev) =>');
  });

  it('P1 conflict open target: CodeExplorer opens comparative diff directly from files', () => {
    const explorer = read('src/client/lilka/features/code/components/organisms/CodeExplorer/CodeExplorer.tsx');
    expect(explorer).toContain('if (isConflict && projectRoot)');
    expect(explorer).toContain('onFocusChangeFile?.(normalizedPath)');
    expect(explorer).not.toContain('if (!target && isConflict)');
  });

  it('P2 explorer badge: selecting agent change opens diff in the editor', () => {
    const sidebar = read('src/client/lilka/features/code/components/organisms/CodeWorkspaceSidebar/CodeWorkspaceSidebar.tsx');
    expect(sidebar).toContain('onAgentChangeSelect={({ path, scopeId }) =>');
    expect(sidebar).toContain('if (scopeId) cowork?.setActiveScopeId(scopeId)');
    expect(sidebar).toContain('openFile(entry.displayAbsolutePath)');

    const explorer = read('src/client/lilka/features/code/components/organisms/CodeExplorer/CodeExplorer.tsx');
    expect(explorer).toContain('onSelect?.({ path: decoration.changePath, scopeId: decoration.scopeId })');
  });

  it('editor diff opens for overlay files regardless of sidebar tab', () => {
    const editor = read('src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx');
    expect(editor).toContain('activeOverlayEntries.length > 0');
    expect(editor).not.toContain('cowork.focusedFilePath &&');
  });

  it('P2 attachments: CodeChatPanel uses functional composer updates', () => {
    const chat = read('src/client/lilka/features/code/components/organisms/CodeChatPanel/CodeChatPanel.tsx');
    expect(chat).toContain('setComposerAttachments((prev) => value(prev))');
    expect(chat).toContain('if (attachment.scopeId) cowork?.setActiveScopeId(attachment.scopeId)');
  });

  it('conflict diff UI: CoworkChangeDiffViewer uses horizontal scroll in the main editor area', () => {
    const viewer = read('src/client/lilka/features/code/components/organisms/CoworkChangeDiffViewer/CoworkChangeDiffViewer.tsx');
    expect(viewer).toContain('overflowX: \'auto\'');
    expect(viewer).toContain('columnLayoutStyle(scopesToShow.length)');
    expect(viewer).not.toContain('Integrar');
  });

  it('Integrar stays only in CoworkChangesPanel sidebar scope headers', () => {
    const panel = read('src/client/lilka/features/code/components/organisms/CoworkChangesPanel/CoworkChangesPanel.tsx');
    expect(panel).toContain('handleIntegrate(scope.id)');
    expect(panel).toContain('Integrar');

    const viewer = read('src/client/lilka/features/code/components/organisms/CoworkChangeDiffViewer/CoworkChangeDiffViewer.tsx');
    expect(viewer).not.toContain('Integrar');

    const editor = read('src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx');
    expect(editor).not.toContain('EditorScopeFooter');
    expect(editor).not.toContain('integrateNow');
  });

  it('Cowork title bar no longer duplicates the Alterações toggle (sidebar tabs own it)', () => {
    const titlebar = read('src/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar.tsx');
    expect(titlebar).not.toContain('showCoworkChangesTab()');
    expect(titlebar).not.toContain("icon=\"Git\"");
  });
});
