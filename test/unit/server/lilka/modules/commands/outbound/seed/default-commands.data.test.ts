import { describe, expect, it } from 'bun:test';
import { DEFAULT_COMMAND_DEFINITIONS, findDefaultCommandDefinition } from '@/server/lilka/commands/outbound/seed/default-commands.data';

describe('default-commands.data', () => {
  it('defines the commit command with conventional commits guidance', () => {
    const commit = findDefaultCommandDefinition('commit');

    expect(commit).toBeDefined();
    expect(commit?.name).toBe('commit');
    expect(commit?.description).toContain('Conventional Commits');
    expect(commit?.inputTemplate).toContain('git status');
    expect(commit?.inputTemplate).toContain('git diff');
    expect(commit?.inputTemplate).toContain('Conventional Commits');
    expect(commit?.inputTemplate).toContain('{{input}}');
    expect(commit?.inputTemplate).toContain('--no-verify');
  });

  it('keeps a single seeded default command catalog entry', () => {
    expect(DEFAULT_COMMAND_DEFINITIONS.map((definition) => definition.name)).toEqual(['commit']);
  });
});
