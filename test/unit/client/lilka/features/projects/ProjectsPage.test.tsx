import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/projects/ProjectsListLayout.tsx'), 'utf-8');

describe('ProjectsListLayout', () => {
  it('keeps the category nav while using ownership and membership labels', () => {
    const code = source();
    expect(code).toContain('<ContextNav items={filterItems}');
    expect(code).toContain("label: 'Meus projetos'");
    expect(code).toContain("label: 'Participo'");
    expect(code).toContain('project.ownerId === currentUserId');
    expect(code).not.toContain("label: 'Compartilhados'");
  });

  it('keeps the home-directory project in the user-owned category', () => {
    const code = source();
    expect(code).toContain('if (!project.remoteId) return true;');
  });

  it('opens projects directly from a card grid without a detail panel or Abrir action', () => {
    const code = source();
    expect(code).toContain("gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 220px), 1fr))'");
    expect(code).toContain('onClick={() => openProject(project.id)}');
    expect(code).toContain("navigate(projectWorkspacePath(projectId, 'broker'))");
    expect(code).not.toContain('ProjectDetailContent');
    expect(code).not.toContain('Abrir projeto');
  });

  it('keeps the floating new-project action and guiding empty state', () => {
    const code = source();
    expect(code).toContain('className="lk-blue"');
    expect(code).toContain('Novo projeto');
    expect(code).toContain('{createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}');
    expect(code).toContain("title={projects.length === 0 ? 'Crie um projeto' : 'Nenhum resultado'}");
  });
});
