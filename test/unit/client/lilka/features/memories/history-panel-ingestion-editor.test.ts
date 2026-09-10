import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Profile Computer History ingestion editor', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/client/lilka/features/memories/components/HistoryPanel.tsx'), 'utf8');

  it('renders the behavior-agency editor for chronicle + memory-extraction scoped to the home project in personal scope', () => {
    expect(source).toContain('SystemBehaviorDetailPanel');
    expect(source).toContain('behaviorKey="chronicle"');
    expect(source).toContain('behaviorKey="memory-extraction"');
    expect(source).toContain("workspaceKind === 'home'");
    // Ingestion editor is personal-scope only (profile), gated by !projectId && homeProjectId.
    expect(source).toContain('!projectId && homeProjectId');
    expect(source).toContain('projects.computer.history.ingestion.a1b2d0');
  });
});
