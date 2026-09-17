import { describe, expect, it } from 'bun:test';
import { DEFAULT_LOCAL_AUTHOR_NAME } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';
import { resolveAuthorDisplayName } from '@/server/lilka/user-settings/domain/services/author-display.resolver';

describe('resolveAuthorDisplayName', () => {
  const localId = '11111111-1111-4111-8111-111111111111';
  const accountId = '22222222-2222-4222-8222-222222222222';

  it('surfaces the linked account name for a local author id that was reconciled', () => {
    const name = resolveAuthorDisplayName(
      { authorId: localId, authorName: 'localnick' },
      [{ localUuid: localId, accountId, accountName: 'Ada Lovelace' }],
    );
    expect(name).toBe('Ada Lovelace');
  });

  it('shows the frozen author name when the local id is not linked', () => {
    const name = resolveAuthorDisplayName({ authorId: localId, authorName: 'localnick' }, []);
    expect(name).toBe('localnick');
  });

  it('falls back to the default name when nothing is available', () => {
    expect(resolveAuthorDisplayName({ authorId: localId, authorName: null }, [])).toBe(DEFAULT_LOCAL_AUTHOR_NAME);
  });

  it('does not rewrite frozen authorship for a foreign author id from another installation', () => {
    const foreignId = '99999999-9999-4999-8999-999999999999';
    const name = resolveAuthorDisplayName(
      { authorId: foreignId, authorName: 'Remote User' },
      [{ localUuid: localId, accountId, accountName: 'Ada Lovelace' }],
    );
    expect(name).toBe('Remote User');
  });

  it('ignores links with a blank account name and uses the frozen name', () => {
    const name = resolveAuthorDisplayName(
      { authorId: localId, authorName: 'localnick' },
      [{ localUuid: localId, accountId, accountName: '   ' }],
    );
    expect(name).toBe('localnick');
  });
});
