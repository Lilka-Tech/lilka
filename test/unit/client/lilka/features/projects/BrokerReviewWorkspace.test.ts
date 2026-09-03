import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolveReviewFilePath } from '@/client/lilka/features/projects/views/reviewWorkspacePaths';

describe('BrokerReviewWorkspace', () => {
  it('resolves review files strictly inside the selected worktree', () => {
    expect(resolveReviewFilePath('/tmp/review', 'src/example.ts')).toBe('/tmp/review/src/example.ts');
    expect(resolveReviewFilePath('/tmp/review/', 'renamed/new.ts')).toBe('/tmp/review/renamed/new.ts');
    expect(resolveReviewFilePath('/tmp/review', '../outside.ts')).toBeNull();
    expect(resolveReviewFilePath('/tmp/review', '/absolute.ts')).toBeNull();
    expect(resolveReviewFilePath('/tmp/review', 'src//empty.ts')).toBeNull();
  });

  it('keeps visited worktree providers mounted and keys editor state per review session', () => {
    const projectPage = readFileSync('src/client/lilka/features/projects/views/WorkspaceChangesView.tsx', 'utf8');
    const workspace = readFileSync('src/client/lilka/features/projects/views/BrokerReviewWorkspace.tsx', 'utf8');
    expect(projectPage).toContain('<BrokerReviewWorkspace');
    expect(projectPage).toContain('key={session.key}');
    expect(workspace).toContain("display: active ? 'flex' : 'none'");
    expect(workspace).toContain('projectId={');
    expect(workspace).toContain(':review:');
    expect(workspace).toContain('terminalSelection={selection}');
  });
});
