import { lstat } from 'node:fs/promises';
import * as path from 'node:path';
import { MARKETPLACE_ROOT } from './marketplace-repository.constants';

export type MarketplaceCatalogSource = {
  /** Remote (or locally hosted) catalog URL. */
  url: string;
  /** Local checkout of the catalog, used by development runs instead of the branch. */
  localRoot: string | null;
};

/**
 * Resolves where a catalog JSON (`index.json` or `skills.json`) comes from.
 * Development reads the catalog committed in this repository so catalog edits
 * are testable without publishing; an explicit URL always wins, and production
 * always resolves to the remote branch.
 */
export async function resolveMarketplaceCatalogSource(defaultUrl: string, kind: 'catalog' | 'skills'): Promise<MarketplaceCatalogSource> {
  const override = (kind === 'catalog' ? process.env.LILKA_MARKETPLACE_CATALOG_URL : process.env.LILKA_MARKETPLACE_INDEX_URL)?.trim();
  const url = override || defaultUrl;
  return { url, localRoot: override ? null : await localMarketplaceRoot() };
}

async function localMarketplaceRoot(): Promise<string | null> {
  const override = process.env.LILKA_MARKETPLACE_LOCAL_ROOT?.trim();
  if (override) return path.resolve(override);
  if (process.env.NODE_ENV === 'production') return null;
  const root = path.join(process.cwd(), MARKETPLACE_ROOT);
  const index = await lstat(path.join(root, 'catalog', 'index.json')).catch(() => null);
  return index?.isFile() ? root : null;
}
