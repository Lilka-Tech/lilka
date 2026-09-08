import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import type { ListingType } from './types';

export const MARKETPLACE_TYPES = {
  agent: { label: 'agente', category: 'Agentes', icon: 'Agents' },
  agency: { label: 'agência', category: 'Agências', icon: 'Agency' },
  skill: { label: 'skill', category: 'Skills', icon: 'Sparkles' },
  plugin: { label: 'plugin', category: 'Plugins', icon: 'Box' },
  tool: { label: 'tool', category: 'Tools', icon: 'Tool' },
  toolPack: { label: 'tool pack', category: 'Tool packs', icon: 'Box' },
  theme: { label: 'tema', category: 'Temas', icon: 'Settings' },
  iconTheme: { label: 'ícones', category: 'Ícones', icon: 'Image' },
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
