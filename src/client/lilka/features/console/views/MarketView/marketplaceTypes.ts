import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import type { ListingType } from './types';

export const MARKETPLACE_TYPES = {
  agent: { label: uiText('components.agent.168fed'), category: uiText('components.agents.9930c6'), icon: 'Agents' },
  agency: { label: uiText('console.agency.bb858c'), category: uiText('components.agencies.24a882'), icon: 'Agency' },
  skill: { label: 'skill', category: 'Skills', icon: 'Sparkles' },
  plugin: { label: 'plugin', category: 'Plugins', icon: 'Box' },
  tool: { label: 'tool', category: 'Tools', icon: 'Tool' },
  toolPack: { label: 'tool pack', category: 'Tool packs', icon: 'Box' },
  theme: { label: uiText('components.theme.ed63f7'), category: uiText('components.themes.e0ea95'), icon: 'Settings' },
  iconTheme: { label: uiText('console.icons.dbc999'), category: uiText('console.icons.3cd9b3'), icon: 'Image' },
  hook: { label: 'Hooks', category: 'DotAgents', icon: 'Prompt' },
} satisfies Record<ListingType, { label: string; category: string; icon: IconName }>;

export const marketplaceTypeLabel = (type: ListingType): string => MARKETPLACE_TYPES[type].label;
export const marketplaceTypeIcon = (type: ListingType): IconName => MARKETPLACE_TYPES[type].icon;

export function countMarketplaceTypes(items: readonly { type: ListingType; installed?: boolean; active?: boolean }[]) {
  const counts = Object.fromEntries(Object.keys(MARKETPLACE_TYPES).map((type) => [type, 0])) as Record<ListingType, number>;
  let installed = 0;
  for (const item of items) {
    counts[item.type] += 1;
    if (item.installed || item.active) installed += 1;
  }
  return { ...counts, discover: items.length, installed };
}
