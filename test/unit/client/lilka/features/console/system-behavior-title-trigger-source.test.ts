import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Conversation Titler Intelligence configuration', () => {
  const source = readFileSync(
    resolve(process.cwd(), 'src/client/lilka/features/console/views/IntelligenceCatalogView/SystemBehaviorDetailPanel.tsx'),
    'utf8',
  );

  it('does not create, activate, pause, or copy resources while saving title configuration', () => {
    expect(source).not.toContain('createTrigger.useMutation');
    expect(source).not.toContain('updateTrigger.useMutation');
    expect(source).not.toContain('copyAgentToProject.useMutation');
  });

  it('states that the title trigger must be configured manually', () => {
    expect(source).toContain('trigger criado manualmente no projeto');
    expect(source).toContain('configure o trigger manualmente no Harness');
  });
});
