import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');

describe('TIG and Git project context UI', () => {
  it('communicates TIG and Git separately without exposing worktree paths', () => {
    const source = read('src/client/lilka/features/projects/components/TigRootBar/TigRootBar.tsx');
    expect(source).toContain('Linha TIG');
    expect(source).toContain('Base Git do trabalho');
    expect(source).toContain('para nova conversa');
    expect(source).toContain('alternativa gerenciada do Lilka às worktrees');
    expect(source).toContain('Nova linha TIG');
    expect(source).toContain('setRootGitBase');
    expect(source).toContain("action: 'commit'");
    expect(source).toContain("action: 'pull'");
    expect(source).toContain("action: 'push'");
    expect(source).toContain('activeRepositoryId');
    expect(source).toContain('Repositório');
    expect(source).toContain('Projeto sem Git');
    expect(source).toContain('enabled: hasGitRepositories');
    expect(source).not.toContain('workspacePath');
  });

  it('publishes the visible Broker or Cowork owner to the shared project chrome', () => {
    const broker = read('src/client/lilka/features/chat/ChatPage.tsx');
    const cowork = read('src/client/lilka/features/projects/views/ProjectCodePage.tsx');
    const layout = read('src/client/lilka/features/projects/ProjectWorkspaceLayout.tsx');
    const harness = read('src/client/lilka/features/projects/harness/HarnessLayout.tsx');
    const bottomBar = read('src/client/lilka/layouts/AppBottomBar/AppBottomBar.tsx');
    expect(broker).toContain("publishActiveWork('broker'");
    expect(cowork).toContain('publishActiveWork(');
    expect(cowork).toContain("'code'");
    expect(layout).toContain('ActiveProjectWorkProvider');
    expect(harness).toContain("section.id !== 'workspaces'");
    expect(bottomBar).toContain('hasGitRepositories ?');
  });
});
