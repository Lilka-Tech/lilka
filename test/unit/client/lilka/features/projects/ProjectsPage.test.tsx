import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = () => readFileSync(join(process.cwd(), 'src/client/lilka/features/projects/ProjectsListLayout.tsx'), 'utf-8');

describe('ProjectsListLayout', () => {
  it('keeps the sidebar navigation with projects, notifications, marketplace and settings entries', () => {
    const code = source();
    expect(code).toContain("uiText('components.projects.2ae76d')");
    expect(code).toContain("uiText('home.title')");
    expect(code).toContain("uiText('inbox.notifications.e9c967')");
    expect(code).toContain('label="Marketplace"');
    expect(code).toContain('label="Console"');
    expect(code).toContain('icon="Settings" label={uiText(\'chat.settings.cfe85a\')}');
    expect(code).not.toContain("uiText('settings.profile.d197d5')");
  });

  it('opens projects directly from a card grid without a detail panel or open action', () => {
    const code = source();
    const gridCss = readFileSync(join(process.cwd(), 'src/client/lilka/features/projects/ProjectsListLayout.module.css'), 'utf-8');
    expect(code).toContain('className={styles.grid}');
    expect(gridCss).toContain('grid-template-columns: repeat(4, 1fr)');
    expect(code).toContain('onOpen={() => openProject(project.id)}');
    expect(code).toContain("navigate(projectWorkspacePath(projectId, 'work')");
    expect(code).not.toContain('ProjectDetailContent');
    expect(code).not.toContain('Open project');
    expect(code).not.toContain('manageButton');
    expect(code).not.toContain('onOpenHarness');
  });

  it('keeps the new-project dialog and searchable empty state', () => {
    const code = source();
    expect(code).toContain("uiText('chat.new.project.77aee6')");
    expect(code).toContain('onClick={() => setCreateOpen(true)}');
    expect(code).toContain('{createOpen && <NewProjectDialog onSubmit={handleNewProject} onClose={() => setCreateOpen(false)} />}');
    expect(code).toContain("uiText('projects.search.projects.63db2a')");
    expect(code).toContain("uiText('projects.could.not.load.projects.99fa0f')");
    expect(code).not.toContain('FolderPlus');
  });
});
