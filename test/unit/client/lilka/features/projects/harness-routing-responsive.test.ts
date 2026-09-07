import { describe, expect, it } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { resolveFromUrl } from '@/client/lilka/features/projects/harness/HarnessLayout';

describe('Harness responsive navigation and canonical routes', () => {
  it('normalizes an unknown resources section to the canonical sharing route', () => {
    expect(resolveFromUrl({ sectionId: 'unknown' }, '/projects/project-1/harness/resources/unknown')).toMatchObject({
      activeCategory: 'resources',
      activeSection: { id: 'sharing' },
      canonicalPath: 'resources/sharing',
    });
  });

  it('keeps valid deep links canonical', () => {
    expect(resolveFromUrl({ sectionId: 'behaviors' }, '/projects/project-1/harness/settings/behaviors')).toMatchObject({
      activeCategory: 'settings',
      activeSection: { id: 'behaviors' },
      canonicalPath: null,
    });
  });

  it('does not hide the Workshop explorer at the narrow viewport breakpoint', async () => {
    const source = await readFile('src/client/lilka/features/projects/harness/HarnessLayout.tsx', 'utf8');
    const narrowRule = source.match(/@media \(max-width: 900px\) \{([\s\S]*?)\n\}/)?.[1] ?? '';
    expect(narrowRule).toContain('[data-harness-explorer]');
    expect(narrowRule).not.toMatch(/\[data-workshop-explorer\][^{]*\{[^}]*display:\s*none/);
  });
});
