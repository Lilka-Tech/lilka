import { describe, expect, it } from 'bun:test';
import { buildSlugCandidates, MAX_SLUG_ATTEMPTS, slugifyCapabilityName } from '@server/api/project-capabilities/domain/helpers/project-capability-slug.helper';

describe('project capability slug helper', () => {
  it('slugifies capability names', () => {
    expect(slugifyCapabilityName('My Cool Skill!')).toBe('my-cool-skill');
    expect(slugifyCapabilityName('   ')).toBe('capability');
  });

  it('builds retry candidates up to the max attempts', () => {
    expect(buildSlugCandidates('my-skill')).toEqual([
      'my-skill',
      'my-skill-2',
      'my-skill-3',
      'my-skill-4',
      'my-skill-5',
      'my-skill-6',
      'my-skill-7',
      'my-skill-8',
      'my-skill-9',
      'my-skill-10',
    ]);
    expect(buildSlugCandidates('my-skill').length).toBe(MAX_SLUG_ATTEMPTS);
  });
});
