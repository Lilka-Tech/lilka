/**
 * Local user identity used to attribute chat messages and tasks. Mirrors the
 * private-memory principal rule: a signed-in account owns its own identity;
 * offline, the installation-local settings row is the stable identity.
 *
 * Authorship is embedded on each message/task and frozen at send time. There is
 * deliberately no avatar/photo — only a stable id and a display name.
 */
export type LocalAuthorSettings = {
  id: string;
  activeAccountId?: string | null;
  activeAccountName?: string | null;
  localDisplayName?: string | null;
};

export interface AuthorIdentity {
  /** Stable author id. The account id when signed in, otherwise the installation-local settings id. */
  authorId: string;
  /** Frozen display name for the author at send time. Never a photo. */
  authorName: string;
}

/** Fallback name shown for a signed-out user who has not set a local username. */
export const DEFAULT_LOCAL_AUTHOR_NAME = 'Local user';

/**
 * Resolves the authorship identity `{ authorId, authorName }` for the current
 * desktop user. `authorId` follows `activeAccountId ?? settings.id` (never null),
 * so offline messages are still attributed to a stable local identity.
 */
export function resolveAuthorIdentity(settings: LocalAuthorSettings): AuthorIdentity {
  const authorId = settings.activeAccountId ?? settings.id;
  const authorName = settings.activeAccountId
    ? settings.activeAccountName?.trim() || settings.localDisplayName?.trim() || DEFAULT_LOCAL_AUTHOR_NAME
    : settings.localDisplayName?.trim() || DEFAULT_LOCAL_AUTHOR_NAME;
  return { authorId, authorName };
}
