import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

/**
 * Guards the wiring that lets the editor area route files to specialized
 * document viewers while keeping Monaco intact for code/text. These are
 * source-level assertions (the repo has no React render harness) that lock in
 * the regression-critical behaviour: binary files must never be pushed into
 * Monaco.
 */
const source = () =>
  readFileSync(
    new URL('../../../../../../../../../src/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.tsx', import.meta.url),
    'utf-8',
  );

describe('CodeEditorArea document viewer routing', () => {
  it('resolves the active strategy and only uses Monaco for monaco-text files', () => {
    const code = source();
    expect(code).toContain('resolveViewerStrategy');
    expect(code).toContain('buildDocumentDescriptor');
    expect(code).toContain("activeStrategy?.loadMode === 'monaco-text'");
    expect(code).toContain('const activeIsMonaco =');
  });

  it('guards the Monaco read effect so viewer files are not loaded as text', () => {
    const code = source();
    expect(code).toContain('if (!activeIsMonaco) return;');
  });

  it('renders the DocumentViewerHost for non-Monaco files', () => {
    const code = source();
    expect(code).toContain('<DocumentViewerHost');
    expect(code).toContain('activeFilePath && !activeIsTerminal && !showExplorer && !activeIsMonaco && !showChangeDiff && activeStrategy && activeDescriptor');
    expect(code).toContain('boundaryRoot={workspaceBoundaryRoot}');
  });

  it('skips viewer files when syncing disk changes into Monaco', () => {
    const code = source();
    expect(code).toContain('if (!isMonacoPath(file.path)) continue;');
  });

  it('lets viewer files handle their own save shortcut', () => {
    const code = source();
    expect(code).toContain("action === 'saveActiveFile' && activeFilePath && !isMonacoPath(activeFilePath)");
  });

  it('offers an open-as-text escape hatch for viewer files', () => {
    const code = source();
    expect(code).toContain('handleOpenAsText');
    expect(code).toContain('onOpenAsText={() => handleOpenAsText(activeFilePath)}');
  });

  it('loads viewer files from the agent worktree via resolveFilesystemPath', () => {
    const code = source();
    expect(code).toContain('const resolveFilesystemPath = useCallback(');
    expect(code).toContain('path={resolveFilesystemPath(activeFilePath)}');
  });

  it('never exposes the Monaco surface without an active file', () => {
    const code = source();
    expect(code).toContain('activeFilePath !== null &&');
    expect(code).toContain('!showChangeDiff &&');
    expect(code).toContain('activeIsTerminal || showExplorer || !activeFilePath || !activeIsMonaco || showChangeDiff');
  });
});
