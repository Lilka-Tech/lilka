import { describe, expect, it } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChangesPanel, makeCommentKey } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';

describe('ChangesPanel repository-qualified comments', () => {
  it('keeps comments on homonymous files in different repositories independent', () => {
    const common = { filePath: 'src/index.ts', line: 4, side: 'added' as const, hunk: '@@ -1,1 +1,1 @@' };

    expect(makeCommentKey({ ...common, repositoryId: 'repo-api' })).not.toBe(makeCommentKey({ ...common, repositoryId: 'repo-web' }));
  });

  it('uses a deterministic single-repository fallback when identity is absent', () => {
    const context = { filePath: 'src/index.ts', line: 4, side: 'added' as const, hunk: '@@ -1,1 +1,1 @@' };

    expect(makeCommentKey(context)).toBe(JSON.stringify([context.filePath, context.side, context.line, context.hunk]));
  });

  it('keeps healthy repository diffs visible while reporting a partial repository failure', () => {
    const html = renderToStaticMarkup(
      createElement(ChangesPanel, {
        changes: [{ path: 'src/api.ts', repositoryId: 'repo-api', repositoryRelativePath: 'api', status: 'modified', hunks: [] }],
        isLoading: false,
        error: null,
        comments: new Map(),
        onAddComment: () => undefined,
        onRemoveComment: () => undefined,
        repositoryIssues: [{ repositoryRelativePath: 'web', freshness: 'failed', statusReason: 'worktree unavailable' }],
      }),
    );

    expect(html).toContain('src/api.ts');
    expect(html).toContain('worktree unavailable');
  });

  it('shows aggregate and repository promotion states without hiding diffs', () => {
    const html = renderToStaticMarkup(
      createElement(ChangesPanel, {
        changes: [{ path: 'src/api.ts', repositoryId: 'repo-api', repositoryRelativePath: 'api', status: 'modified', hunks: [] }],
        isLoading: false,
        error: null,
        comments: new Map(),
        onAddComment: () => undefined,
        onRemoveComment: () => undefined,
        promotion: {
          status: 'conflicted',
          error: null,
          members: [
            { repositoryId: 'repo-api', repositoryRelativePath: 'api', status: 'complete', error: null },
            { repositoryId: 'repo-web', repositoryRelativePath: 'web', status: 'conflicted', error: 'branch moved' },
          ],
        },
      }),
    );

    expect(html).toContain('Integração multi-repo');
    expect(html).toContain('Conflito');
    expect(html).toContain('branch moved');
    expect(html).toContain('src/api.ts');
  });
});
