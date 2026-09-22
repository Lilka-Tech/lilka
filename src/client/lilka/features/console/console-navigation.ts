import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { personalSettingsPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';

export type ConsoleCategoryId = 'intelligence' | 'capabilities' | 'integrations' | 'system';
export type ConsoleSectionId =
  | 'catalog'
  | 'knowledge'
  | 'plugins'
  | 'mcp'
  | 'acp'
  | 'models'
  | 'providers'
  | 'oauth'
  | 'usage'
  | 'computer-use'
  | 'transcription'
  | 'execution'
  | 'secrets'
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
    label: uiText('console.intelligence.b8e0b1'),
    icon: 'Agents',
    sections: [
      { id: 'catalog', label: 'Intelligence', icon: 'Agents', owner: 'runtime' },
      { id: 'knowledge', label: 'Knowledge', icon: 'Sparkles', owner: 'runtime' },
    ],
  },
  {
    id: 'capabilities',
    label: uiText('components.capabilities.a4a9d4'),
    icon: 'Sparkles',
    sections: [{ id: 'plugins', label: 'Plugins', icon: 'Box', owner: 'runtime' }],
  },
  {
    id: 'integrations',
    label: uiText('console.integrations.935a73'),
    icon: 'Web',
    sections: [
      { id: 'mcp', label: 'MCP', icon: 'Web', owner: 'runtime' },
      { id: 'acp', label: 'ACP', icon: 'Model', owner: 'runtime' },
      { id: 'models', label: 'Models', icon: 'Model', owner: 'runtime' },
      { id: 'providers', label: 'Providers', icon: 'Tool', owner: 'runtime' },
      { id: 'oauth', label: 'OAuth', icon: 'Lock', owner: 'runtime' },
    ],
  },
  {
    id: 'system',
    label: uiText('components.system.c00416'),
    icon: 'Settings',
    sections: [
      { id: 'usage', label: uiText('components.usage.and.costs.5fc88f'), icon: 'Activity', owner: 'runtime' },
      { id: 'computer-use', label: 'Computer Use', icon: 'Lock', owner: 'device' },
      { id: 'transcription', label: uiText('console.transcription.cd57aa'), icon: 'Mic', owner: 'device' },
      { id: 'execution', label: uiText('console.execution.52a6ac'), icon: 'Activity', owner: 'device' },
      { id: 'secrets', label: uiText('console.secrets.7b4c21'), icon: 'Lock', owner: 'runtime' },
      { id: 'updates', label: uiText('console.updates.cfeb11'), icon: 'Download', owner: 'device' },
    ],
  },
];

export const DEFAULT_CONSOLE_LOCATION = { category: 'intelligence' as const, section: 'catalog' as const };

/** All console sections flattened, each tagged with its owning category. */
export const CONSOLE_SECTIONS: readonly (ConsoleSectionDefinition & { category: ConsoleCategoryId })[] = CONSOLE_CATEGORIES.flatMap((category) =>
  category.sections.map((section) => ({ ...section, category: category.id })),
);

/** Resolve a section by id alone (embedded hub does not carry the category in the URL). */
export function findConsoleSection(section: string | undefined): (ConsoleSectionDefinition & { category: ConsoleCategoryId }) | null {
  return CONSOLE_SECTIONS.find((candidate) => candidate.id === section) ?? null;
}

export function isConsoleSectionId(value: string | undefined): value is ConsoleSectionId {
  return CONSOLE_SECTIONS.some((candidate) => candidate.id === value);
}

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
    memory: personalSettingsPath('memory'),
    memories: personalSettingsPath('memory'),
    skills: consolePath('intelligence', 'catalog'),
    plugins: consolePath('capabilities', 'plugins'),
    mcp: consolePath('integrations', 'mcp'),
    acp: consolePath('integrations', 'acp'),
    ai: consolePath('integrations', 'models'),
    appearance: personalSettingsPath('appearance'),
    settings: personalSettingsPath('appearance'),
  };
  return (nav && destinations[nav]) || consolePath(DEFAULT_CONSOLE_LOCATION.category, DEFAULT_CONSOLE_LOCATION.section);
}

export function retiredConsoleDestination(path: string): string {
  if (/^\/console\/intelligence\/memor(?:y|ies)(?:[/?#]|$)/.test(path)) return personalSettingsPath('memory');
  if (/^\/console\/intelligence\/behaviors(?:[/?#]|$)/.test(path)) return '/projects';
  if (/^\/console\/capabilities\/skills(?:[/?#]|$)/.test(path)) return consolePath('intelligence', 'catalog');
  return path;
}
