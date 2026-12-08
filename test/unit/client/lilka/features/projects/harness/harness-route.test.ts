import { describe, expect, it } from 'bun:test';
import { resolveFromUrl } from '@/client/lilka/features/projects/harness/HarnessLayout';

const projectId = 'proj-1';
const base = `/projects/${projectId}/harness`;

describe('resolveFromUrl', () => {
  it('resolves the general settings section inside Resources without redirect', () => {
    const result = resolveFromUrl({ sectionId: 'general' }, `${base}/resources/general`);
    expect(result.activeCategory).toBe('resources');
    expect(result.activeSection?.id).toBe('general');
    expect(result.canonicalPath).toBeNull();
  });

  it('canonicalizes the retired settings route into Resources', () => {
    const result = resolveFromUrl({ sectionId: 'general' }, `${base}/settings/general/extra`);
    expect(result.canonicalPath).toBe('resources/general');
  });

  it('resolves workshop category', () => {
    const result = resolveFromUrl({}, `${base}/workshop/agents`);
    expect(result.activeCategory).toBe('workshop');
    expect(result.activeSection).toBeNull();
    expect(result.canonicalPath).toBeNull();
  });

  it('falls back to first resources section for unknown paths', () => {
    const result = resolveFromUrl({}, `${base}/resources/unknown`);
    expect(result.activeCategory).toBe('resources');
    expect(result.canonicalPath).toBe('resources/agents');
  });
});
