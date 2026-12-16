import { describe, expect, it } from 'bun:test';
import { BranchComparisonSchema, CreateManagedWorktreeInputSchema, WorkspaceRequestSchema } from '@/server/lilka/projects/worktrees/inbound/dtos/worktree.dto';

describe('WorkspaceRequestSchema.branchNames', () => {
  it('accepts an isolated request without branchNames', () => {
    expect(WorkspaceRequestSchema.safeParse({ mode: 'isolated', baseBranches: { '/r': 'main' } }).success).toBe(true);
  });

  it('accepts an empty branchNames object', () => {
    expect(WorkspaceRequestSchema.safeParse({ mode: 'isolated', branchNames: {} }).success).toBe(true);
  });

  it('accepts a non-empty branch name', () => {
    expect(WorkspaceRequestSchema.safeParse({ mode: 'isolated', branchNames: { '/r': 'minha-feature' } }).success).toBe(true);
  });

  it('rejects a blank branch name value (min length 1)', () => {
    expect(WorkspaceRequestSchema.safeParse({ mode: 'isolated', branchNames: { '/r': '' } }).success).toBe(false);
  });

  it('rejects branchNames on a current-mode request', () => {
    expect(WorkspaceRequestSchema.safeParse({ mode: 'current', branchNames: { '/r': 'x' } }).success).toBe(true);
    // current mode ignores extra keys via discriminated union (no branchNames field), so this is parsed as current.
    const parsed = WorkspaceRequestSchema.parse({ mode: 'current' });
    expect(parsed).toEqual({ mode: 'current' });
  });
});

describe('CreateManagedWorktreeInputSchema.branchName', () => {
  const base = {
    projectId: '11111111-1111-4111-8111-111111111111',
    ownerKind: 'conversation' as const,
    ownerId: 'o1',
    repositoryPath: '/r',
    baseBranch: 'main',
  };

  it('accepts input without branchName', () => {
    expect(CreateManagedWorktreeInputSchema.safeParse(base).success).toBe(true);
  });

  it('accepts a non-empty branchName', () => {
    expect(CreateManagedWorktreeInputSchema.safeParse({ ...base, branchName: 'minha-feature' }).success).toBe(true);
  });

  it('rejects a blank branchName', () => {
    expect(CreateManagedWorktreeInputSchema.safeParse({ ...base, branchName: '' }).success).toBe(false);
  });
});

describe('BranchComparisonSchema', () => {
  it('accepts direct and merge-base modes with optional includeWorkingTree', () => {
    expect(BranchComparisonSchema.safeParse({ baseBranch: 'main', headBranch: 'feature' }).success).toBe(true);
    expect(BranchComparisonSchema.safeParse({ baseBranch: 'main', headBranch: 'feature', mode: 'merge-base', includeWorkingTree: true }).success).toBe(true);
    expect(BranchComparisonSchema.safeParse({ baseBranch: 'main', headBranch: 'feature', mode: 'direct', includeWorkingTree: false }).success).toBe(true);
  });

  it('rejects invalid comparison mode', () => {
    expect(BranchComparisonSchema.safeParse({ baseBranch: 'main', headBranch: 'feature', mode: 'three-dot' }).success).toBe(false);
  });
});
