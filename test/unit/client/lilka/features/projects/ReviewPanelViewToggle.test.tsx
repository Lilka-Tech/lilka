import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const source = () => readFileSync('src/client/lilka/features/projects/views/ReviewPanelViewToggle.tsx', 'utf8');

describe('ReviewPanelViewToggle', () => {
  it('orders controls as changes, terminal, then files group with explorer tools', () => {
    const code = source();
    expect(code.indexOf("aria-label=\"Alterações\"")).toBeLessThan(code.indexOf("aria-label=\"Terminal\""));
    expect(code.indexOf("aria-label=\"Terminal\"")).toBeLessThan(code.indexOf("aria-label=\"Arquivos\""));
    expect(code.indexOf("aria-label=\"Arquivos\"")).toBeLessThan(code.indexOf('aria-label="Ferramentas do explorador"'));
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
    expect(code).toContain("if (view === 'terminal')");
  });
});
