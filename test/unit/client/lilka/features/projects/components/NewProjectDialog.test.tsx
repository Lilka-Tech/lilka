import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/projects/components/NewProjectDialog.tsx'), 'utf-8');

describe('NewProjectDialog', () => {
  it('delegates modal behavior and accessibility to the shared Dialog primitive', () => {
    const code = source();
    expect(code).toContain("import { Dialog } from '@/client/lilka/components/ui/dialog';");
    expect(code).toContain('<Dialog open onClose={onClose} width={560}');
    expect(code).not.toContain('zIndex');
    expect(code).not.toContain('useModalFocus');
  });

  it('localizes the dialog title through the i18n catalog', () => {
    const code = source();
    expect(code).toContain("uiText('chat.new.project.77aee6')");
  });

  it('renders ProjectForm wired to onSubmit and onClose (cancel)', () => {
    const code = source();
    expect(code).toContain('<ProjectForm onSubmit={onSubmit} onCancel={onClose} />');
  });
});
