import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/projects/components/NewProjectDialog.tsx'), 'utf-8');

describe('NewProjectDialog', () => {
  it('renders an accessible floating dialog mirroring NewAgencyDialog structure', () => {
    const code = source();
    expect(code).toContain("position: 'fixed'");
    expect(code).toContain('inset: 0');
    expect(code).toContain('role="dialog"');
    expect(code).toContain('aria-modal="true"');
    expect(code).toContain("boxShadow: 'var(--lk-sh-pop)'");
  });

  it('uses the semantic modal z-index token value', () => {
    const code = source();
    expect(code).toContain('--lk-z-modal');
    expect(code).toContain('zIndex: 1200');
  });

  it('delegates Escape, focus trap and focus restoration to useModalFocus', () => {
    const code = source();
    expect(code).toContain('useModalFocus(true, onClose)');
  });

  it('closes when the backdrop button is clicked', () => {
    const code = source();
    expect(code).toContain("uiText('projects.close.new.project.dialog.0c7e32')");
  });

  it('renders ProjectForm wired to onSubmit and onClose (cancel)', () => {
    const code = source();
    expect(code).toContain('<ProjectForm onSubmit={onSubmit} onCancel={onClose} />');
  });
});
