import { describe, expect, it } from 'bun:test';
import { makeCommentKey } from '@/client/lilka/features/chat/components/ChangesPanel';
import type { ReviewCommentAttachment } from '@/client/lilka/features/chat/components/ChatComposer';
import { semanticMessageParts } from '@/client/lilka/features/chat/components/MessagesList/MessagesList';
import { uploadAttachments } from '@/client/lilka/features/chat/uploadAttachments';

describe('review comment attachments', () => {
  it('keeps removed and added lines distinct even when path and line number match', () => {
    const base = { filePath: 'src/app.ts', line: 12, hunk: '@@ -12,1 +12,1 @@' } as const;
    expect(makeCommentKey({ ...base, side: 'removed' })).not.toBe(makeCommentKey({ ...base, side: 'added' }));
  });

  it('preserves the strict structured payload without treating it as a file', async () => {
    const review: ReviewCommentAttachment = {
      kind: 'review-comment',
      id: 'review:src/app.ts:12',
      filePath: 'src/app.ts',
      line: 12,
      side: 'added',
      comment: 'Trate este retorno antes de continuar.',
      hunk: '@@ -10,2 +10,4 @@',
      revisionId: 'revision-1',
      diffVersion: 'diff-1',
    };

    expect(await uploadAttachments([review])).toEqual([review]);
  });

  it('continues converting ordinary file attachments to stream metadata', async () => {
    expect(await uploadAttachments([{ id: 'file-1', name: 'notes.md', extension: 'md', size: 42, path: '/tmp/notes.md', mimeType: 'text/markdown' }])).toEqual([
      { kind: undefined, id: 'file-1', name: 'notes.md', mimeType: 'text/markdown', size: 42, path: '/tmp/notes.md' },
    ]);
  });

  it('separates semantic review and integration parts from visible message text', () => {
    const result = semanticMessageParts([
      { type: 'text', text: 'Veja este ponto.' },
      {
        type: 'review-comment',
        id: 'review-1',
        filePath: 'src/app.ts',
        line: 2,
        side: 'added',
        comment: 'Corrija.',
        hunk: '+ x',
        revisionId: 'revision-1',
        diffVersion: 'diff-1',
      },
      {
        type: 'workspace-integration',
        title: 'Trabalho integrado',
        revisionId: 'revision-1',
        commitSha: 'abc123',
        checkpointSha: 'base123',
        changedFiles: ['src/app.ts'],
        promotedAt: '2026-08-20T00:00:00.000Z',
      },
    ]);
    expect(result.visibleContent).toEqual([{ type: 'text', text: 'Veja este ponto.' }]);
    expect(result.reviews).toHaveLength(1);
    expect(result.integrations).toHaveLength(1);
  });
});
