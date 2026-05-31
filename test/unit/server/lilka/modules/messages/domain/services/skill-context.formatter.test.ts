import { describe, expect, it } from 'bun:test';
import { formatDirectSkillMetadata } from '@/server/lilka/messages/domain/services/skill-context.formatter';

describe('formatDirectSkillMetadata', () => {
  it('returns an empty string when no skills are attached', () => {
    expect(formatDirectSkillMetadata([])).toBe('');
  });

  it('formats skill name, description, and file paths', () => {
    const result = formatDirectSkillMetadata([
      {
        name: 'Browser',
        description: 'Automate browser tasks',
        files: [{ path: 'SKILL.md' }, { path: 'scripts/run.js' }],
      },
    ]);

    expect(result).toBe('Skills disponíveis neste agente:\n\n## Browser\nAutomate browser tasks\nArquivos: SKILL.md, scripts/run.js');
  });

  it('omits the files line when a skill has no files', () => {
    const result = formatDirectSkillMetadata([{ name: 'Research', description: 'Deep research workflows' }]);

    expect(result).toBe('Skills disponíveis neste agente:\n\n## Research\nDeep research workflows');
    expect(result).not.toContain('Arquivos:');
  });
});
