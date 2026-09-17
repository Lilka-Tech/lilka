import { describe, expect, it } from 'bun:test';
import { DEFAULT_LOCAL_AUTHOR_NAME, resolveAuthorIdentity } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';

describe('resolveAuthorIdentity', () => {
  const localId = '11111111-1111-4111-8111-111111111111';
  const accountId = '22222222-2222-4222-8222-222222222222';

  it('uses the account id and cached account name when signed in', () => {
    expect(resolveAuthorIdentity({ id: localId, activeAccountId: accountId, activeAccountName: 'Ada Lovelace', localDisplayName: 'localnick' })).toEqual({
      authorId: accountId,
      authorName: 'Ada Lovelace',
    });
  });

  it('falls back to the local username when signed in without a cached account name', () => {
    expect(resolveAuthorIdentity({ id: localId, activeAccountId: accountId, activeAccountName: null, localDisplayName: 'localnick' })).toEqual({
      authorId: accountId,
      authorName: 'localnick',
    });
  });

  it('uses the local username as author when signed out', () => {
    expect(resolveAuthorIdentity({ id: localId, activeAccountId: null, localDisplayName: 'Grace' })).toEqual({
      authorId: localId,
      authorName: 'Grace',
    });
  });

  it('falls back to the default local author name when signed out with no username', () => {
    expect(resolveAuthorIdentity({ id: localId })).toEqual({
      authorId: localId,
      authorName: DEFAULT_LOCAL_AUTHOR_NAME,
    });
  });

  it('treats blank/whitespace usernames as unset', () => {
    expect(resolveAuthorIdentity({ id: localId, localDisplayName: '   ' }).authorName).toBe(DEFAULT_LOCAL_AUTHOR_NAME);
  });

  it('never returns a null author id', () => {
    expect(resolveAuthorIdentity({ id: localId }).authorId).toBe(localId);
  });
});
