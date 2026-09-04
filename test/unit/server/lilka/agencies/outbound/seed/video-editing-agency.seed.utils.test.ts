import { describe, expect, it } from 'bun:test';
import {
  buildDuplicateToCanonicalMap,
  findDuplicateStepIds,
  findRootStepByName,
  hasCoreVideoEditingSteps,
  remapAllowedNextStepIds,
  stepIdentityKey,
} from '@/server/lilka/agencies/outbound/seed/video-editing-agency.seed.utils';

describe('video-editing-agency.seed.utils', () => {
  it('groups steps by parent and name', () => {
    expect(stepIdentityKey({ id: '1', name: 'Edit', parentId: 'parent' })).toBe('parent:Edit');
    expect(stepIdentityKey({ id: '2', name: 'Understand', parentId: null })).toBe('root:Understand');
  });

  it('detects duplicate step ids', () => {
    const duplicates = findDuplicateStepIds([
      { id: 'edit-1', name: 'Edit', parentId: 'parallel' },
      { id: 'edit-2', name: 'Edit', parentId: 'parallel' },
      { id: 'audio-1', name: 'Audio', parentId: 'parallel' },
    ]);

    expect(duplicates).toEqual(['edit-2']);
  });

  it('requires all core root steps', () => {
    const partial = [
      { id: 'u', name: 'Understand', parentId: null },
      { id: 'p', name: 'Editorial Parallel', parentId: null },
    ];
    expect(hasCoreVideoEditingSteps(partial)).toBe(false);

    const complete = [
      ...partial,
      { id: 'b', name: 'Build Video', parentId: null },
      { id: 'r', name: 'Review', parentId: null },
    ];
    expect(hasCoreVideoEditingSteps(complete)).toBe(true);
  });

  it('finds root steps by name', () => {
    const steps = [
      { id: 'child', name: 'Edit', parentId: 'parallel' },
      { id: 'root', name: 'Understand', parentId: null },
    ];
    expect(findRootStepByName(steps, 'Understand')?.id).toBe('root');
    expect(findRootStepByName(steps, 'Edit')).toBeUndefined();
  });

  it('remaps allowed next step ids through canonical map', () => {
    const map = buildDuplicateToCanonicalMap([
      { id: 'edit-1', name: 'Edit', parentId: 'parallel' },
      { id: 'edit-2', name: 'Edit', parentId: 'parallel' },
    ]);

    expect(remapAllowedNextStepIds(['edit-2', 'edit-2', 'build'], map)).toEqual(['edit-1', 'build']);
  });
});
