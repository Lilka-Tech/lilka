import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { handoffSettingsPath, personalSettingsPath, projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';

export type ConsoleCategoryId = 'intelligence' | 'providers';
export type ConsoleSectionId =
  | 'overview'
  | 'agents'
  | 'lines'
  | 'commands'
  | 'skills'
  | 'tools'
  | 'hooks'
  | 'mcp'
  | 'plugins'
  | 'knowledge'
  | 'providers'
  | 'models'
  | 'acp'
  | 'oauth';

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
    label: uiText('console.nav.group.intelligence'),
    icon: 'Agents',
    sections: [
      { id: 'overview', label: uiText('console.nav.overview'), icon: 'Grid', owner: 'runtime' },
      { id: 'agents', label: uiText('components.agents.9930c6'), icon: 'Agents', owner: 'runtime' },
      { id: 'lines', label: uiText('console.nav.lines'), icon: 'Agency', owner: 'runtime' },
      { id: 'commands', label: uiText('components.commands.0c3e00'), icon: 'Terminal', owner: 'runtime' },
      { id: 'skills', label: 'Skills', icon: 'Sparkles', owner: 'runtime' },
      { id: 'tools', label: uiText('console.tools.1edaef'), icon: 'Tool', owner: 'runtime' },
      { id: 'hooks', label: uiText('console.nav.hooks'), icon: 'Zap', owner: 'runtime' },
      { id: 'mcp', label: 'MCP', icon: 'Web', owner: 'runtime' },
      { id: 'plugins', label: 'Plugins', icon: 'Box', owner: 'runtime' },
      { id: 'knowledge', label: 'Knowledge', icon: 'Book', owner: 'runtime' },
    ],
  },
  {
    id: 'providers',
    label: uiText('console.nav.group.providers'),
    icon: 'Sliders',
    sections: [
      { id: 'providers', label: 'Providers', icon: 'Sliders', owner: 'runtime' },
      { id: 'models', label: 'Models', icon: 'Model', owner: 'runtime' },
      { id: 'acp', label: 'ACP', icon: 'Code', owner: 'runtime' },
      { id: 'oauth', label: 'OAuth', icon: 'Lock', owner: 'runtime' },
    ],
  },
];

export const DEFAULT_CONSOLE_LOCATION = {
  category: 'intelligence' as const,
  section: 'overview' as const,
};

/** All console sections flattened, each tagged with its owning category. */
export const CONSOLE_SECTIONS: readonly (ConsoleSectionDefinition & {
  category: ConsoleCategoryId;
})[] = CONSOLE_CATEGORIES.flatMap((category) => category.sections.map((section) => ({ ...section, category: category.id })));

const CONSOLE_SECTION_ALIASES: Record<string, ConsoleSectionId> = {
  catalog: 'overview',
  agencies: 'lines',
};

/** Resolve canonical or aliased section id (e.g. legacy `catalog` -> `overview`). */
export function resolveConsoleSectionId(value: string | undefined): ConsoleSectionId | null {
  if (!value) return null;
  const normalized = CONSOLE_SECTION_ALIASES[value] ?? value;
  return isConsoleSectionId(normalized) ? normalized : null;
}

/** Resolve a section by id alone (embedded hub does not carry the category in the URL). */
export function findConsoleSection(section: string | undefined): (ConsoleSectionDefinition & { category: ConsoleCategoryId }) | null {
  const resolvedId = resolveConsoleSectionId(section);
  if (!resolvedId) return null;
  return CONSOLE_SECTIONS.find((candidate) => candidate.id === resolvedId) ?? null;
}

export function isConsoleSectionId(value: string | undefined): value is ConsoleSectionId {
  return CONSOLE_SECTIONS.some((candidate) => candidate.id === value);
}

export function findConsoleLocation(category: string | undefined, section: string | undefined) {
  const categoryDefinition = CONSOLE_CATEGORIES.find((candidate) => candidate.id === category);
  if (!categoryDefinition) return null;
  const resolvedId = resolveConsoleSectionId(section);
  const sectionDefinition = categoryDefinition.sections.find((candidate) => candidate.id === resolvedId);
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
    catalog: consolePath('intelligence', 'overview'),
    intelligence: consolePath('intelligence', 'overview'),
    knowledge: consolePath('intelligence', 'knowledge'),
    memory: '/projects',
    memories: '/projects',
    agents: consolePath('intelligence', 'agents'),
    lines: consolePath('intelligence', 'lines'),
    agencies: consolePath('intelligence', 'lines'),
    commands: consolePath('intelligence', 'commands'),
    skills: consolePath('intelligence', 'skills'),
    tools: consolePath('intelligence', 'tools'),
    hooks: consolePath('intelligence', 'hooks'),
    plugins: consolePath('intelligence', 'plugins'),
    mcp: consolePath('intelligence', 'mcp'),
    acp: consolePath('providers', 'acp'),
    models: consolePath('providers', 'models'),
    providers: consolePath('providers', 'providers'),
    oauth: consolePath('providers', 'oauth'),
    ai: consolePath('providers', 'models'),
    updates: personalSettingsPath('execution'),
    usage: projectsHubPath('usage'),
    transcription: handoffSettingsPath('transcription'),
    execution: personalSettingsPath('execution'),
    appearance: projectsHubPath('marketplace', 'theme'),
    settings: personalSettingsPath('account'),
  };
  return (nav && destinations[nav]) || consolePath(DEFAULT_CONSOLE_LOCATION.category, DEFAULT_CONSOLE_LOCATION.section);
}

export function retiredConsoleDestination(path: string): string {
  if (/^\/console\/intelligence\/memor(?:y|ies)(?:[/?#]|$)/.test(path)) return '/projects';
  if (/^\/console\/intelligence\/behaviors(?:[/?#]|$)/.test(path)) return '/projects';
  if (/^\/console\/intelligence\/catalog(?:[/?#]|$)/.test(path)) return consolePath('intelligence', 'overview');
  if (/^\/console\/capabilities\/skills(?:[/?#]|$)/.test(path)) return consolePath('intelligence', 'skills');
  if (/^\/console\/capabilities\/plugins(?:[/?#]|$)/.test(path)) return consolePath('intelligence', 'plugins');
  if (/^\/console\/integrations\/mcp(?:[/?#]|$)/.test(path)) return consolePath('intelligence', 'mcp');
  if (/^\/console\/integrations\/acp(?:[/?#]|$)/.test(path)) return consolePath('providers', 'acp');
  if (/^\/console\/integrations\/models(?:[/?#]|$)/.test(path)) return consolePath('providers', 'models');
  if (/^\/console\/integrations\/providers(?:[/?#]|$)/.test(path)) return consolePath('providers', 'providers');
  if (/^\/console\/integrations\/oauth(?:[/?#]|$)/.test(path)) return consolePath('providers', 'oauth');
  if (/^\/console\/system\/updates(?:[/?#]|$)/.test(path)) return personalSettingsPath('execution');
  if (/^\/console\/system\/secrets(?:[/?#]|$)/.test(path)) return '/projects';
  if (/^\/console\/system\/usage(?:[/?#]|$)/.test(path)) return projectsHubPath('usage');
  if (/^\/console\/system\/transcription(?:[/?#]|$)/.test(path)) return handoffSettingsPath('transcription');
  if (/^\/console\/system\/execution(?:[/?#]|$)/.test(path)) return personalSettingsPath('execution');
  return path;
}
