import type { IconName } from '@/client/lilka/components/atoms/Icon';

export type ConsoleCategoryId = 'intelligence' | 'capabilities' | 'integrations' | 'system';
export type ConsoleSectionId =
  | 'catalog'
  | 'knowledge'
  | 'skills'
  | 'plugins'
  | 'mcp'
  | 'acp'
  | 'models'
  | 'providers'
  | 'usage'
  | 'computer-use'
  | 'transcription'
  | 'execution'
  | 'updates';

export interface ConsoleSectionDefinition {
  id: ConsoleSectionId;
  label: string;
  icon: IconName;
  owner: 'runtime' | 'device';
}

export interface ConsoleCategoryDefinition {
  id: ConsoleCategoryId;
  label: string;
  icon: IconName;
  sections: readonly ConsoleSectionDefinition[];
}

export const CONSOLE_CATEGORIES: readonly ConsoleCategoryDefinition[] = [
  {
    id: 'intelligence',
    label: 'Inteligência',
    icon: 'Agents',
    sections: [
      { id: 'catalog', label: 'Intelligence', icon: 'Agents', owner: 'runtime' },
      { id: 'knowledge', label: 'Knowledge', icon: 'Sparkles', owner: 'runtime' },
    ],
  },
  {
    id: 'capabilities',
    label: 'Capacidades',
    icon: 'Sparkles',
    sections: [
      { id: 'skills', label: 'Skills', icon: 'Sparkles', owner: 'runtime' },
      { id: 'plugins', label: 'Plugins', icon: 'Box', owner: 'runtime' },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrações',
    icon: 'Web',
    sections: [
      { id: 'mcp', label: 'MCP', icon: 'Web', owner: 'runtime' },
      { id: 'acp', label: 'ACP', icon: 'Model', owner: 'runtime' },
      { id: 'models', label: 'Models', icon: 'Model', owner: 'runtime' },
      { id: 'providers', label: 'Providers', icon: 'Tool', owner: 'runtime' },
    ],
  },
  {
    id: 'system',
    label: 'Sistema',
    icon: 'Settings',
    sections: [
      { id: 'usage', label: 'Uso e custos', icon: 'Activity', owner: 'runtime' },
      { id: 'computer-use', label: 'Computer Use', icon: 'Lock', owner: 'device' },
      { id: 'transcription', label: 'Transcrição', icon: 'Mic', owner: 'device' },
      { id: 'execution', label: 'Execução', icon: 'Activity', owner: 'device' },
      { id: 'updates', label: 'Atualizações', icon: 'Download', owner: 'device' },
    ],
  },
];

export const DEFAULT_CONSOLE_LOCATION = { category: 'intelligence' as const, section: 'catalog' as const };

export function findConsoleLocation(category: string | undefined, section: string | undefined) {
  const categoryDefinition = CONSOLE_CATEGORIES.find((candidate) => candidate.id === category);
  if (!categoryDefinition) return null;
  const sectionDefinition = categoryDefinition.sections.find((candidate) => candidate.id === section);
  return sectionDefinition ? { category: categoryDefinition, section: sectionDefinition } : null;
}

export function consolePath(category: ConsoleCategoryId, section?: ConsoleSectionId): string {
  const definition = CONSOLE_CATEGORIES.find((candidate) => candidate.id === category);
  const selected = definition?.sections.find((candidate) => candidate.id === section) ?? definition?.sections[0];
  return `/console/${category}/${selected?.id ?? DEFAULT_CONSOLE_LOCATION.section}`;
}

export function legacyConsolePath(nav: string | null): string {
  const destinations: Record<string, string> = {
    behaviors: '/projects',
    knowledge: consolePath('intelligence', 'knowledge'),
    memory: '/settings/memory',
    memories: '/settings/memory',
    skills: consolePath('capabilities', 'skills'),
    plugins: consolePath('capabilities', 'plugins'),
    mcp: consolePath('integrations', 'mcp'),
    acp: consolePath('integrations', 'acp'),
    ai: consolePath('integrations', 'models'),
    appearance: '/settings/appearance',
    settings: '/settings/appearance',
  };
  return (nav && destinations[nav]) || consolePath(DEFAULT_CONSOLE_LOCATION.category, DEFAULT_CONSOLE_LOCATION.section);
}

export function retiredConsoleDestination(path: string): string {
  if (/^\/console\/intelligence\/memor(?:y|ies)(?:[/?#]|$)/.test(path)) return '/settings/memory';
  if (/^\/console\/intelligence\/behaviors(?:[/?#]|$)/.test(path)) return '/projects';
  return path;
}
