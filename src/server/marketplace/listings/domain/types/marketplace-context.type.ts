/**
 * Local shape describing the tRPC request context as consumed by the `listings`
 * module. This intentionally duplicates only the fields that `listings` reads
 * — keeping the module decoupled from `marketplace/users`, which owns the
 * concrete context middleware.
 *
 * Structural typing guarantees any object produced by the users' context
 * middleware satisfies this shape at the `@Ctx()` boundary.
 */
export interface MarketplaceContext {
  /** Resolved seller id for the authenticated user, or `null` when anonymous. */
  sellerId: string | null;
}
