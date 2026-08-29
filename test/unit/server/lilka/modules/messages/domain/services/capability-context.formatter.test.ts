import { describe, expect, it } from 'bun:test';
import { formatDirectSkillInstructions } from '@/server/lilka/messages/domain/services/capability-context.formatter';

describe('formatDirectSkillInstructions', () => {
  it('includes complete SKILL.md files in attachment order and excludes supporting files', () => {
    const result = formatDirectSkillInstructions([
      {
        name: 'First',
        description: 'First workflow',
        files: [
          { path: 'references/example.md', content: 'MUST NOT BE INJECTED' },
          { path: 'SKILL.md', content: '---\nname: first\n---\n\nFollow every step.\n' },
        ],
      },
      {
        name: 'Second',
        description: 'Second workflow',
        files: [{ path: 'nested/SKILL.md', content: '# Second instructions' }],
      },
    ]);

    expect(result).toContain('### SKILL.md\n---\nname: first\n---\n\nFollow every step.\n');
    expect(result).toContain('### SKILL.md\n# Second instructions');
    expect(result).not.toContain('MUST NOT BE INJECTED');
    expect(result.indexOf('## First')).toBeLessThan(result.indexOf('## Second'));
  });

  it('falls back to name and description when SKILL.md is missing or empty', () => {
    const result = formatDirectSkillInstructions([
      { name: 'Legacy', description: 'Legacy workflow', files: [{ path: 'README.md', content: 'supporting content' }] },
      { name: 'Empty', description: 'Empty workflow', files: [{ path: 'SKILL.md', content: '   ' }] },
    ]);

    expect(result).toContain('## Legacy\n\nLegacy workflow');
    expect(result).toContain('## Empty\n\nEmpty workflow');
    expect(result).not.toContain('supporting content');
    expect(result).not.toContain('### SKILL.md');
  });
});
