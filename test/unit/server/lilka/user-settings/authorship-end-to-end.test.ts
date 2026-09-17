import { describe, expect, it } from 'bun:test';
import { resolveAuthorDisplayName } from '@/server/lilka/user-settings/domain/services/author-display.resolver';
import { DEFAULT_LOCAL_AUTHOR_NAME, resolveAuthorIdentity } from '@/server/lilka/user-settings/domain/services/author-identity.resolver';
import { EMPTY_PROJECT_SNAPSHOT, ProjectSnapshotSchema } from '@/server/shared/schemas/project-snapshot.schema';

/**
 * Exercises the full authorship lifecycle without a live server:
 * offline authoring -> portable snapshot -> import on another install ->
 * login-time display reconciliation. Confirms embedded authorship is preserved
 * (never rewritten) and that a later account link only affects display.
 */
describe('authorship end-to-end flow', () => {
  const localId = '11111111-1111-4111-8111-111111111111';
  const accountId = '22222222-2222-4222-8222-222222222222';

  it('carries offline authorship through a portable snapshot and preserves it on the recipient', () => {
    // 1. Offline user with a local username authors a message.
    const author = resolveAuthorIdentity({ id: localId, activeAccountId: null, localDisplayName: 'Grace' });
    expect(author).toEqual({ authorId: localId, authorName: 'Grace' });

    // 2. The message is exported into a portable snapshot (schema-validated).
    const snapshot = structuredClone(EMPTY_PROJECT_SNAPSHOT);
    snapshot.conversations.items.push({
      ref: 'conversation:e2e',
      title: 'Offline chat',
      kind: 'agent' as never,
      surface: 'chat' as never,
      updatedAt: '2026-01-01T00:00:00.000Z',
      messages: [
        {
          ref: 'message:e2e',
          role: 'user' as never,
          content: 'shared offline',
          authorId: author.authorId,
          authorName: author.authorName,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    const parsed = ProjectSnapshotSchema.parse(snapshot);
    const imported = parsed.conversations.items[0].messages[0];
    expect(imported).toMatchObject({ authorId: localId, authorName: 'Grace' });

    // 3. A recipient on another install imports it: authorship is frozen, shown as-is.
    const recipientDisplay = resolveAuthorDisplayName({ authorId: imported.authorId!, authorName: imported.authorName }, []);
    expect(recipientDisplay).toBe('Grace');
  });

  it('reconciles the local author to the account name at login without rewriting the message', () => {
    // Message authored offline under the local id.
    const stored = { authorId: localId, authorName: 'Grace' };

    // After login, an identity link maps the local id to the account.
    const links = [{ localUuid: localId, accountId, accountName: 'Grace Hopper' }];
    expect(resolveAuthorDisplayName(stored, links)).toBe('Grace Hopper');

    // The stored (frozen) authorship is unchanged — only the display resolves differently.
    expect(stored).toEqual({ authorId: localId, authorName: 'Grace' });

    // Signing in now attributes new messages directly to the account.
    const signedIn = resolveAuthorIdentity({ id: localId, activeAccountId: accountId, activeAccountName: 'Grace Hopper' });
    expect(signedIn).toEqual({ authorId: accountId, authorName: 'Grace Hopper' });
  });

  it('shows the frozen foreign author for a message from an unknown installation', () => {
    const foreign = { authorId: '99999999-9999-4999-8999-999999999999', authorName: 'Remote Person' };
    expect(resolveAuthorDisplayName(foreign, [{ localUuid: localId, accountId, accountName: 'Grace Hopper' }])).toBe('Remote Person');
  });

  it('falls back to the default name when authorship is entirely absent (legacy v9 import)', () => {
    const legacy = structuredClone(EMPTY_PROJECT_SNAPSHOT) as unknown as Record<string, any>;
    legacy.schemaVersion = 9;
    legacy.conversations.items = [
      {
        ref: 'conversation:legacy',
        title: 'Legacy',
        kind: 'agent',
        surface: 'chat',
        updatedAt: '2026-01-01T00:00:00.000Z',
        messages: [{ ref: 'message:legacy', role: 'user', content: 'old', createdAt: '2026-01-01T00:00:00.000Z' }],
      },
    ];
    const migrated = ProjectSnapshotSchema.parse(legacy);
    const message = migrated.conversations.items[0].messages[0];
    expect(resolveAuthorDisplayName({ authorId: message.authorId ?? 'unknown', authorName: message.authorName ?? null }, [])).toBe(DEFAULT_LOCAL_AUTHOR_NAME);
  });
});
