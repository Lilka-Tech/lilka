import { describe, expect, it } from 'bun:test';
import { resolveFromUrl } from '@/client/lilka/features/projects/harness/HarnessLayout';

describe('Harness responsive navigation and canonical routes', () => {
  it('normalizes an unknown resources section to the canonical agents route', () => {
    expect(resolveFromUrl({ sectionId: 'unknown' }, '/projects/project-1/harness/resources/unknown')).toMatchObject({
      activeCategory: 'resources',
      activeSection: { id: 'agents' },
      canonicalPath: 'resources/agents',
    });
  });

  it('normalizes the retired settings category into Resources', () => {
    expect(resolveFromUrl({ sectionId: 'unknown' }, '/projects/project-1/harness/settings/unknown')).toMatchObject({
      activeCategory: 'resources',
      activeSection: { id: 'general' },
      canonicalPath: 'resources/general',
    });
  });

  it('resolves the retired Hook settings deep link to the Hooks resource', () => {
    expect(resolveFromUrl({ sectionId: 'hooks' }, '/projects/project-1/harness/settings/hooks')).toMatchObject({
      activeCategory: 'resources',
      activeSection: { id: 'hooks' },
      canonicalPath: 'resources/hooks',
    });
  });
});
