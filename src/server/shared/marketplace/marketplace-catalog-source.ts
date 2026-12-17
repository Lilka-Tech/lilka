import { lstat } from 'node:fs/promises';
import * as path from 'node:path';
import { MARKETPLACE_ROOT } from './marketplace-repository.constants';

export type MarketplaceCatalogSource = {
  /** Remote (or locally hosted) catalog URL. */
  url: string;
  /** Local checkout of the catalog, used by development runs instead of the branch. */
  localRoot: string | null;
  /** Shipped read-only catalog bundled inside packaged desktop builds (offline/rate-limit fallback). */
  bundledRoot: string | null;
};

/**
 * Resolves where a catalog JSON (`index.json` or `skills.json`) comes from.
 * Development reads the catalog committed in this repository so catalog edits
 * are testable without publishing; an explicit URL always wins, and production
 * resolves to the remote branch with an optional bundled read-only fallback.
 */
export async function resolveMarketplaceCatalogSource(defaultUrl: string, kind: 'catalog' | 'skills'): Promise<MarketplaceCatalogSource> {
  const override = (kind === 'catalog' ? process.env.LILKA_MARKETPLACE_CATALOG_URL : process.env.LILKA_MARKETPLACE_INDEX_URL)?.trim();
  const url = override || defaultUrl;
  if (override) return { url, localRoot: null, bundledRoot: null };
  const [localRoot, bundledRoot] = await Promise.all([localMarketplaceRoot(), bundledMarketplaceRoot()]);
  return { url, localRoot, bundledRoot };
}

async function hasCatalogIndex(root: string): Promise<boolean> {
  const index = await lstat(path.join(root, 'catalog', 'index.json')).catch(() => null);
  return Boolean(index?.isFile());
}

async function localMarketplaceRoot(): Promise<string | null> {
  const override = process.env.LILKA_MARKETPLACE_LOCAL_ROOT?.trim();
  if (override) return path.resolve(override);
  if (process.env.NODE_ENV === 'production') return null;
  const root = path.join(process.cwd(), MARKETPLACE_ROOT);
  return (await hasCatalogIndex(root)) ? root : null;
}

async function bundledMarketplaceRoot(): Promise<string | null> {
  const envRoot = process.env.LILKA_MARKETPLACE_BUNDLED_ROOT?.trim();
  if (!envRoot) return null;
  const resolved = path.resolve(envRoot);
  return (await hasCatalogIndex(resolved)) ? resolved : null;
}
