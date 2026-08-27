import { describe, expect, test } from 'bun:test';
import type { ChatComposerAttachment } from '@/client/lilka/features/chat/components/ChatComposer';
import { reviewCommentsForScope } from '@/client/lilka/features/code/utils/coworkReviewComments';

const scopeAComment: ChatComposerAttachment = {
  kind: 'review-comment',
  id: 'review:a:1',
  filePath: 'src/a.ts',
  line: 1,
  side: 'added',
  hunk: 'h1',
  comment: 'fix this',
  revisionId: 'rev-a',
  diffVersion: 'rev-a',
  scopeId: 'scope-a',
  snapshotId: 'rev-a',
  changeVersion: 1,
};

const scopeBComment: ChatComposerAttachment = {
  ...scopeAComment,
  id: 'review:b:1',
  scopeId: 'scope-b',
  revisionId: 'rev-b',
  diffVersion: 'rev-b',
};

describe('reviewCommentsForScope', () => {
  test('returns true only when the scope still has review comments', () => {
    expect(reviewCommentsForScope([scopeAComment, scopeBComment], 'scope-a')).toBe(true);
    expect(reviewCommentsForScope([scopeBComment], 'scope-a')).toBe(false);
  });

  test('ignores non-review attachments', () => {
    const fileAttachment: ChatComposerAttachment = {
      id: 'attachment:/tmp/x.ts',
      name: 'x.ts',
      extension: 'ts',
      size: 1,
      path: '/tmp/x.ts',
    };
    expect(reviewCommentsForScope([fileAttachment, scopeBComment], 'scope-a')).toBe(false);
  });
});
