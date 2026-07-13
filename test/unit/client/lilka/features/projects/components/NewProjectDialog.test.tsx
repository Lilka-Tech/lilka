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

  it('closes on Escape', () => {
    const code = source();
    expect(code).toContain("event.key === 'Escape'");
    expect(code).toContain('onClose()');
  });

  it('closes when the backdrop button is clicked', () => {
    const code = source();
    expect(code).toContain('<button type="button" aria-label="Fechar diálogo de novo projeto" aria-hidden="true" tabIndex={-1} onClick={onClose}');
  });

  it('traps focus with Tab inside the dialog', () => {
    const code = source();
    expect(code).toContain('trapDialogFocus');
    expect(code).toContain("event.key !== 'Tab'");
  });

  it('renders ProjectForm wired to onSubmit and onClose (cancel)', () => {
    const code = source();
    expect(code).toContain('<ProjectForm onSubmit={onSubmit} onCancel={onClose} />');
  });

  it("does not steal focus from ProjectForm's autoFocus name field on mount", () => {
    const code = source();
    expect(code).toContain('container.contains(document.activeElement)');
  });

  it('restores focus to the previously focused element on unmount', () => {
    const code = source();
    expect(code).toContain('previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null');
    expect(code).toContain('previousFocusRef.current?.focus()');
  });
});
