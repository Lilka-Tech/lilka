import { describe, expect, it } from 'bun:test';
import { resolveReviewFilePath } from '@/client/lilka/features/projects/views/reviewWorkspacePaths';

describe('BrokerReviewWorkspace', () => {
  it('resolves review files strictly inside the selected worktree', () => {
    expect(resolveReviewFilePath('/tmp/review', 'src/example.ts')).toBe('/tmp/review/src/example.ts');
    expect(resolveReviewFilePath('/tmp/review/', 'renamed/new.ts')).toBe('/tmp/review/renamed/new.ts');
    expect(resolveReviewFilePath('/tmp/review', '../outside.ts')).toBeNull();
    expect(resolveReviewFilePath('/tmp/review', '/absolute.ts')).toBeNull();
    expect(resolveReviewFilePath('/tmp/review', 'src//empty.ts')).toBeNull();
  });
});
