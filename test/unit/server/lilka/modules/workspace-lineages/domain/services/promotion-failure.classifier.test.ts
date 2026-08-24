import { describe, expect, it } from 'bun:test';
import { isGitMergeConflictFailure } from '@/server/lilka/workspace-lineages/domain/services/promotion-failure.classifier';

describe('isGitMergeConflictFailure', () => {
  it('detects merge-tree and patch conflict failures', () => {
    expect(isGitMergeConflictFailure('merge-tree failed with conflicts in src/app.ts')).toBe(true);
    expect(isGitMergeConflictFailure('Applied patch src/app.ts with conflicts.')).toBe(true);
    expect(isGitMergeConflictFailure('Automatic merge failed; fix conflicts and then commit the result.')).toBe(true);
  });

  it('does not treat workspace overlap or retryable preflight failures as git merge conflicts', () => {
    expect(isGitMergeConflictFailure('destination conflict')).toBe(false);
    expect(isGitMergeConflictFailure('Workspace files conflict: source changed since baseline (notes/plan.md).')).toBe(false);
    expect(isGitMergeConflictFailure('Destination repository "/repo" has uncommitted changes; promotion was preserved for retry.')).toBe(false);
    expect(isGitMergeConflictFailure('Destination branch "main" is not checked out (current: "feature").')).toBe(false);
  });
});
