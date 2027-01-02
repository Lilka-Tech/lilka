import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import type { ContextNavGroup } from '@/client/lilka/components/shells/ContextNav';
import { t as uiText } from '@/client/lilka/i18n';
import type { ListingType, MarketCategory } from './types';

export const MARKETPLACE_TYPES = {
  agent: { label: uiText('components.agent.168fed'), category: uiText('components.agents.9930c6'), icon: 'Agents' },
  line: { label: uiText('marketplace.type.line'), category: uiText('console.nav.lines'), icon: 'Agency' },
  skill: { label: 'skill', category: 'Skills', icon: 'Sparkles' },
  plugin: { label: 'plugin', category: 'Plugins', icon: 'Box' },
  tool: { label: 'tool', category: 'Tools', icon: 'Tool' },
  toolPack: { label: 'tool pack', category: 'Tool packs', icon: 'Box' },
  theme: { label: uiText('components.theme.ed63f7'), category: uiText('components.themes.e0ea95'), icon: 'Settings' },
  iconTheme: { label: uiText('console.icons.dbc999'), category: uiText('console.icons.3cd9b3'), icon: 'Image' },
  hook: { label: 'Hook Pack', category: 'Hooks', icon: 'Zap' },
  triggerPack: { label: 'Trigger Pack', category: 'Trigger packs', icon: 'Zap' },
} satisfies Record<ListingType, { label: string; category: string; icon: IconName }>;

export const MARKETPLACE_CAPABILITY_CATEGORIES: readonly (ListingType | 'mcp')[] = [
  'agent',
  'line',
  'skill',
  'tool',
  'toolPack',
  'hook',
  'triggerPack',
  'mcp',
  'plugin',
];

export const MARKETPLACE_APPEARANCE_CATEGORIES: readonly ListingType[] = ['iconTheme'];

const ALL_MARKET_CATEGORIES: readonly MarketCategory[] = ['discover', 'installed', ...MARKETPLACE_CAPABILITY_CATEGORIES, ...MARKETPLACE_APPEARANCE_CATEGORIES];

export const marketplaceTypeLabel = (type: ListingType): string => MARKETPLACE_TYPES[type].label;
export const marketplaceTypeIcon = (type: ListingType): IconName => MARKETPLACE_TYPES[type].icon;

export function isAppearanceType(type: ListingType | 'mcp'): boolean {
  return type === 'theme' || type === 'iconTheme';
}

export function isCapabilityType(type: ListingType | 'mcp'): boolean {
  return !isAppearanceType(type);
}

export function isMarketCategory(value: string | null | undefined): value is MarketCategory {
  return Boolean(value && (ALL_MARKET_CATEGORIES as readonly string[]).includes(value));
}

export function marketplaceCategoryLabel(category: MarketCategory): string {
  if (category === 'discover') return uiText('components.discover.61c735');
  if (category === 'installed') return uiText('components.installed.242117');
  if (category === 'mcp') return uiText('marketplace.type.mcp');
  return MARKETPLACE_TYPES[category].category;
}

export function marketplaceCategoryIcon(category: MarketCategory): IconName {
  if (category === 'discover') return 'Search';
  if (category === 'installed') return 'Check';
  if (category === 'mcp') return 'Web';
  return MARKETPLACE_TYPES[category].icon;
}

export function countMarketplaceTypes(items: readonly { type: ListingType; installed?: boolean; active?: boolean }[]) {
  const counts = Object.fromEntries(Object.keys(MARKETPLACE_TYPES).map((type) => [type, 0])) as Record<ListingType, number>;
  let installed = 0;
  for (const item of items) {
    counts[item.type] += 1;
    if (item.installed || item.active) installed += 1;
  }
  return { ...counts, discover: items.length, installed };
}

export function countMarketplaceCategories(
  items: readonly { type: ListingType; tags?: readonly string[]; installed?: boolean; active?: boolean }[],
  activeScope: 'user' | 'project' = 'user',
): Record<MarketCategory, number> {
  const base = countMarketplaceTypes(items);
  let mcp = 0;
  let installed = 0;
  for (const item of items) {
    if (item.tags?.some((tag) => tag.toLowerCase() === 'mcp')) mcp += 1;
    const matchesScope = activeScope === 'user' || !isAppearanceType(item.type);
    if (matchesScope && (item.installed || item.active)) installed += 1;
  }
  return { ...base, installed, mcp };
}

export function buildMarketplaceNavGroups(counts: Partial<Record<MarketCategory, number>>): ContextNavGroup[] {
  const toNavItem = (id: MarketCategory) => {
    const count = counts[id];
    return {
      id,
      label: marketplaceCategoryLabel(id),
      icon: marketplaceCategoryIcon(id),
      count: typeof count === 'number' && count > 0 ? count : undefined,
    };
  };

  return [
    {
      id: 'primary',
      label: '',
      items: [toNavItem('discover'), toNavItem('installed')],
    },
    {
      id: 'capabilities',
      label: uiText('marketplace.nav.group.capabilities'),
      items: MARKETPLACE_CAPABILITY_CATEGORIES.map(toNavItem),
    },
    {
      id: 'appearance',
      label: uiText('marketplace.nav.group.appearance'),
      items: MARKETPLACE_APPEARANCE_CATEGORIES.map(toNavItem),
    },
  ];
}
