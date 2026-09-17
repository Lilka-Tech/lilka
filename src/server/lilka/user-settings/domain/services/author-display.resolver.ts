import { DEFAULT_LOCAL_AUTHOR_NAME } from './author-identity.resolver';

/** A minimal view of an identity link used to resolve display names. */
export interface IdentityLinkView {
  localUuid: string;
  accountId: string;
  accountName?: string | null;
}

/** The embedded authorship stored on a message/task. */
export interface StoredAuthorship {
  authorId: string;
  authorName?: string | null;
}

/**
 * Resolves the display name to show for a message/task author.
 *
 * Messages carry immutable, embedded authorship. When a local author id was
 * later linked to a signed-in account, we surface the account's canonical name;
 * otherwise we show the frozen name captured at send time. Nothing is rewritten.
 */
export function resolveAuthorDisplayName(authorship: StoredAuthorship, links: Iterable<IdentityLinkView>): string {
  const linkByLocal = new Map<string, IdentityLinkView>();
  for (const link of links) linkByLocal.set(link.localUuid, link);
  const link = linkByLocal.get(authorship.authorId);
  const canonical = link?.accountName?.trim();
  if (canonical) return canonical;
  const frozen = authorship.authorName?.trim();
  return frozen || DEFAULT_LOCAL_AUTHOR_NAME;
}
