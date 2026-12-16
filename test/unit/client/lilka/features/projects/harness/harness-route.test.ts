import { describe, expect, it } from 'bun:test';
import { resolveFromUrl } from '@/client/lilka/features/projects/harness/HarnessLayout';
import { HARNESS_SECTIONS } from '@/client/lilka/features/projects/harness/harness.types';

const projectId = 'proj-1';
const base = `/projects/${projectId}/harness`;

describe('resolveFromUrl', () => {
  it('retires legacy project settings/hooks, behaviors, and system-one routes in HARNESS_SECTIONS', () => {
    expect(HARNESS_SECTIONS.some((section) => section.path === 'settings/hooks')).toBe(false);
    expect(HARNESS_SECTIONS.some((section) => section.path === 'settings/behaviors')).toBe(false);
    expect(HARNESS_SECTIONS.some((section) => section.path === 'settings/system-one')).toBe(false);
    expect(HARNESS_SECTIONS.some((section) => section.path === 'resources/general')).toBe(true);
  });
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

  it('canonicalizes the retired workshop category into Resources', () => {
    const result = resolveFromUrl({}, `${base}/workshop/agents`);
    expect(result.activeCategory).toBe('resources');
    expect(result.activeSection?.id).toBe('agents');
    expect(result.canonicalPath).toBe('resources/agents');
  });

  it('falls back to first resources section for unknown paths', () => {
    const result = resolveFromUrl({}, `${base}/resources/unknown`);
    expect(result.activeCategory).toBe('resources');
    expect(result.canonicalPath).toBe('resources/agents');
  });
});
