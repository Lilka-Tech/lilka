import type React from 'react';
import { Icon } from '@/client/lilka/components/ui/icon';

/**
 * Editorial placeholder for the marketplace browsing surface.
 *
 * The pre-refactor implementation spoke to a `marketplaceClientRouter` on the
 * lilka tRPC server. That router (and the underlying `marketplace-client`
 * module) was removed during the Apr-11 marketplace refactor. Listings, create,
 * publish, browse, and install now live exclusively on the standalone
 * marketplace NestJS app (`src/server/marketplace/listings/inbound/routers/`).
 *
 * Bringing browsing back into the client requires one of:
 *   1. Exposing a marketplace-client module in the lilka server that proxies
 *      selected procedures (`browseListings`, `getListingById`, `importPackage`)
 *      to the marketplace backend.
 *   2. Pointing the client's tRPC link at the marketplace server directly and
 *      generating a second `AppRouter` type for it.
 *
 * Until either path ships, this surface renders a typeset "coming back soon"
 * card — aligned to the Editorial IDE design tokens — so the Management mode
 * nav item remains a first-class destination instead of an empty div.
 */
export const MarketplaceDashboard: React.FC = () => {
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-y-auto px-[var(--spacing-8)] py-[var(--spacing-10)]">
      <div className="flex max-w-[520px] flex-col items-center gap-[var(--spacing-4)] text-center">
        <span
          aria-hidden="true"
          className="flex h-16 w-16 items-center justify-center rounded-[var(--radius-lg)] border border-[var(--border-hex)] bg-surface-container-high text-fg-subtle"
        >
          <Icon name="package" size={28} />
        </span>

        <h2 className="font-display text-[length:var(--text-3xl)] leading-[var(--leading-tight)] tracking-[-0.015em] text-fg">
          The marketplace is being rebound.
        </h2>

        <p className="font-editorial text-[length:var(--text-lg)] leading-[var(--leading-snug)] text-fg-muted">
          Browsing, publishing, and installation are moving to a dedicated service. The shelves will be restocked soon.
        </p>

        <p className="text-[length:var(--text-sm)] leading-[var(--leading-body)] text-fg-subtle">
          Tracking issue: <span className="font-mono text-fg-muted">lilka/marketplace-client #rebind</span>
        </p>

        <a
          href="https://github.com/lilka/lilka/issues"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-[var(--spacing-3)] inline-flex items-center gap-[var(--spacing-2)] rounded-[var(--radius-md)] border border-[var(--accent-hex)] bg-accent px-[var(--spacing-4)] py-[var(--spacing-2)] text-[length:var(--text-sm)] font-medium text-accent-foreground transition-[background,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-[var(--accent-hover)] hover:translate-y-[-1px] focus-visible:outline-none motion-reduce:transition-none"
        >
          Follow the rebuild
          <span aria-hidden="true">&rarr;</span>
        </a>
      </div>
    </div>
  );
};
