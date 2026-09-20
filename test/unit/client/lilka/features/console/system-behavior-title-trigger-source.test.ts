import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Behaviors hub in-place editor', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/client/lilka/features/projects/harness/sections/SystemBehaviorDetailPanel.tsx'), 'utf8');

  it('edits agency-backed behaviors in place (shared prompt + steps + schedule), not by redirecting to Workshop', () => {
    // No agent picker and no navigation to the Workshop agencies list.
    expect(source).not.toContain('projectHarnessWorkshopPath');
    expect(source).not.toContain('useNavigate');
    // Consumes the new behavior structure fields and mutations.
    expect(source).toContain('updateBehaviorSharedPrompt.useMutation');
    expect(source).toContain('updateBehaviorSteps.useMutation');
    expect(source).toContain('updateBehaviorTrigger.useMutation');
    expect(source).toContain('behavior?.sharedPrompt');
    expect(source).toContain('behavior?.steps');
    expect(source).toContain('triggerTimezone');
  });

  it('never creates, activates, or copies resources from the Behaviors hub', () => {
    expect(source).not.toContain('createTrigger.useMutation');
    expect(source).not.toContain('copyAgentToProject.useMutation');
  });

  it('offers step add/remove/reorder controls', () => {
    expect(source).toContain('projects.add.step.a1b2ce');
    expect(source).toContain('components.move.up.a1b2ca');
    expect(source).toContain('components.move.down.a1b2cb');
  });
});
