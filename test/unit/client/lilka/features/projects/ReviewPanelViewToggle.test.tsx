import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = () => readFileSync('src/client/lilka/features/projects/views/ReviewPanelViewToggle.tsx', 'utf8');

describe('ReviewPanelViewToggle', () => {
  it('orders controls as changes, terminal, then files group with explorer tools', () => {
    const code = source();
    expect(code.indexOf("uiText('chat.changes.bf529a')")).toBeLessThan(code.indexOf('aria-label="Terminal"'));
    expect(code.indexOf('aria-label="Terminal"')).toBeLessThan(code.indexOf("uiText('components.files.be74c5')"));
    expect(code.indexOf("uiText('components.files.be74c5')")).toBeLessThan(code.indexOf("uiText('code.explorer.tools.fd0247')"));
  });

  it('keeps folder, eye, and search inside the files group shell', () => {
    const code = source();
    expect(code).toContain('filesGroupStyle');
    expect(code).toContain('filesToolbarSlotStyle');
    expect(code).not.toContain('filesExpanded');
    expect(code).not.toContain('TOOLBAR_EXPAND_MS');
  });

  it('re-clicks on changes or files navigate to files root', () => {
    const code = source();
    expect(code).toContain('onNavigateToFilesRoot?.()');
    expect(code).toContain("if (view === 'changes')");
    expect(code).toContain("if (view === 'files')");
    expect(code).toContain("view === 'terminal' || view === 'sidechats'");
  });
});
