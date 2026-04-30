import type { MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';

export type AppearanceMarketplaceFilter = 'all' | 'icon-theme' | 'color-theme' | 'installed' | 'compatible';

export const filterLabels: Record<AppearanceMarketplaceFilter, string> = {
  all: 'All',
  'icon-theme': 'Icon themes',
  'color-theme': 'Color themes',
  installed: 'Installed',
  compatible: 'Compatible',
};

export const filterOptions = Object.keys(filterLabels) as AppearanceMarketplaceFilter[];

export function matchesFilter(extension: MarketplaceAppearanceExtension, filter: AppearanceMarketplaceFilter) {
  if (filter === 'icon-theme') return extension.categories.includes('icon-theme') || extension.categories.includes('product-icon-theme');
  if (filter === 'color-theme') return extension.categories.includes('color-theme');
  if (filter === 'installed') return extension.installed;
  if (filter === 'compatible') return extension.compatible;
  return true;
}

export function formatCategory(category: MarketplaceAppearanceExtension['categories'][number]) {
  if (category === 'icon-theme') return 'Icon theme';
  if (category === 'color-theme') return 'Color theme';
  return 'Product icon theme';
}

export function formatSourceInfo(source: MarketplaceAppearanceExtension['source']): { label: string; fg: string; bg: string; border: string } {
  if (source === 'open-vsx') return { label: 'Open VSX', fg: 'var(--lk-info)', bg: 'var(--lk-info-soft)', border: 'var(--lk-info)' };
  if (source === 'lilka-marketplace') return { label: 'Lilka Marketplace', fg: 'var(--lk-accent)', bg: 'var(--lk-accent-soft)', border: 'var(--lk-accent)' };
  if (source === 'vsix') return { label: 'VSIX', fg: 'var(--lk-run)', bg: 'var(--lk-run-soft)', border: 'var(--lk-run)' };
  return { label: 'Local catalog', fg: 'var(--lk-ok)', bg: 'var(--lk-ok-soft)', border: 'var(--lk-ok)' };
}
