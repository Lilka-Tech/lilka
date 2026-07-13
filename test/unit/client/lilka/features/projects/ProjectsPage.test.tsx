import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/projects/ProjectsPage.tsx'), 'utf-8');

describe('ProjectsPage minimalist header', () => {
  it('keeps only the sr-only h1 for accessibility, no visible eyebrow/title/description', () => {
    const code = source();
    expect(code).toContain('<h1 className="lk-sr-only">Projetos</h1>');
    expect(code).not.toContain('Catálogo');
    expect(code).not.toContain('projeto(s)');
    expect(code).not.toContain('<h2');
    expect(code).not.toContain('Abra um projeto para acessar Chat, Cowork, Gerenciar e Harness');
  });

  it('does not reference the removed catalog scope label', () => {
    const code = source();
    expect(code).not.toContain('PROJECTS_CATALOG_SCOPE_LABEL');
  });

  it('renders the "Novo projeto" action with the dark + info-blue variant', () => {
    const code = source();
    expect(code).toContain('className="lk-blue"');
    expect(code).toContain('Novo projeto');
  });

  it('opens the floating NewProjectDialog instead of an inline panel', () => {
    const code = source();
    expect(code).toContain("import { NewProjectDialog } from './components/NewProjectDialog'");
    expect(code).toContain('{createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}');
    expect(code).not.toContain('createPanelStyle');
  });

  it('keeps a minimal, guiding empty-state description without removing it entirely', () => {
    const code = source();
    expect(code).toContain('title="Crie um projeto"');
    expect(code).toContain('description="Agrupe agentes, agências, arquivos e conversas em um contexto."');
  });
});
