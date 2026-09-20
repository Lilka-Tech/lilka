import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = () => readFileSync('src/client/lilka/features/projects/views/ReviewPanelViewToggle.tsx', 'utf8');

describe('ReviewPanelViewToggle', () => {
  it('orders controls as files, changes, terminal, side chats, then subagents', () => {
    const code = source();
    expect(code.indexOf("uiText('components.files.be74c5')")).toBeLessThan(code.indexOf("uiText('chat.changes.bf529a')"));
    expect(code.indexOf("uiText('chat.changes.bf529a')")).toBeLessThan(code.indexOf('aria-label="Terminal"'));
    expect(code.indexOf('aria-label="Terminal"')).toBeLessThan(code.indexOf("uiText('sideChats.title')"));
    expect(code.indexOf("uiText('sideChats.title')")).toBeLessThan(code.indexOf("uiText('subagentDialogue.title')"));
    expect(code).not.toContain("uiText('code.explorer.tools.fd0247')");
  });

  it('keeps navigation left aligned without mixing in explorer tools', () => {
    const code = source();
    expect(code).toContain("justifyContent: 'flex-start'");
    expect(code).not.toContain('filesSlotWrapStyle');
    expect(code).not.toContain('filesToolbarSlotStyle');
    expect(code).not.toContain('filesExpanded');
    expect(code).not.toContain('TOOLBAR_EXPAND_MS');
  });

  it('re-clicks on changes or files navigate to files root', () => {
    const code = source();
    expect(code).toContain('onNavigateToFilesRoot?.()');
    expect(code).toContain("if (view === 'changes')");
    expect(code).toContain("if (view === 'files')");
    expect(code).toContain("view === 'terminal' || view === 'sidechats' || view === 'subagents'");
  });
});
