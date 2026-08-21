import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Harness trigger header actions contract', () => {
  it('renders embedded actions through a portal instead of feeding ReactNode state back to the parent', () => {
    const triggersView = read('src/client/lilka/features/console/views/TriggersView.tsx');
    const harnessLayout = read('src/client/lilka/features/projects/harness/HarnessLayout.tsx');
    const legacySection = read('src/client/lilka/features/projects/views/sections/ProjectTriggersSection.tsx');

    expect(triggersView).toContain('createPortal(headerActions, headerActionsTarget)');
    expect(triggersView).not.toContain('onRegisterActions');
    expect(harnessLayout).not.toContain('useState<ReactNode>');
    expect(legacySection).not.toContain('useState<ReactNode>');
  });
});
