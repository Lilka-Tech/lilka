import { t as uiText } from '@/client/lilka/i18n';
export type HarnessCategory = 'resources' | 'workshop';

export interface HarnessCategoryConfig {
  id: HarnessCategory;
  label: string;
  icon: string;
}

export const HARNESS_CATEGORIES: HarnessCategoryConfig[] = [
  { id: 'resources', label: uiText('components.resources.fb7f24'), icon: 'Layers' },
  { id: 'workshop', label: 'Workshop', icon: 'Sparkles' },
];

export interface HarnessSectionDef {
  id: string;
  label: string;
  icon: string;
  category: HarnessCategory;
  /** Route segment appended after the category. */
  path: string;
  /** Where this resource lives inside the project's portable `.agents/` root. */
  sourcePath?: string;
}

export const HARNESS_SECTIONS: HarnessSectionDef[] = [
  // Resources
  {
    id: 'agents',
    label: uiText('projects.linked.agents.1e2a03'),
    icon: 'Agents',
    category: 'resources',
    path: 'resources/agents',
    sourcePath: '.agents/agents/',
  },
  {
    id: 'agencies',
    label: uiText('projects.linked.agencies.d20415'),
    icon: 'Agency',
    category: 'resources',
    path: 'resources/agencies',
    sourcePath: '.agents/agencies/',
  },
  { id: 'tasks', label: uiText('projects.tasks.and.runs.1c0514'), icon: 'Check', category: 'resources', path: 'resources/tasks', sourcePath: '.agents/tasks/' },
  {
    id: 'conversations',
    label: uiText('components.conversations.86d0e6'),
    icon: 'Chat',
    category: 'resources',
    path: 'resources/conversations',
    sourcePath: '.agents/conversations/',
  },
  {
    id: 'commands',
    label: uiText('components.commands.0c3e00'),
    icon: 'Terminal',
    category: 'resources',
    path: 'resources/commands',
    sourcePath: '.agents/commands/',
  },
  {
    id: 'memories',
    label: uiText('projects.memories.51bd01'),
    icon: 'Brain',
    category: 'resources',
    path: 'resources/memories',
    sourcePath: '.agents/memory/',
  },
  { id: 'skills', label: 'Skills', icon: 'Sparkles', category: 'resources', path: 'resources/skills', sourcePath: '.agents/skills/' },
  {
    id: 'hooks',
    label: uiText('hooks.dotagents.title'),
    icon: 'Zap',
    category: 'resources',
    path: 'resources/hooks',
    sourcePath: '.agents/hooks/',
  },
  { id: 'tools', label: 'Tools', icon: 'Tool', category: 'resources', path: 'resources/tools', sourcePath: '.agents/tools/' },
  { id: 'knowledge', label: 'Knowledge', icon: 'Sparkles', category: 'resources', path: 'resources/knowledge', sourcePath: '.agents/knowledge/' },
  {
    id: 'secrets',
    label: uiText('secrets.harness.section.label.2b7e51'),
    icon: 'Lock',
    category: 'resources',
    path: 'resources/secrets',
    sourcePath: '.agents/.env',
  },
  {
    id: 'recordings',
    label: uiText('components.recordings.af7ab8'),
    icon: 'PlayO',
    category: 'resources',
    path: 'resources/recordings',
    sourcePath: '.agents/recordings/',
  },
  { id: 'triggers', label: 'Triggers', icon: 'Zap', category: 'resources', path: 'resources/triggers', sourcePath: '.agents/triggers/' },
  {
    id: 'improvements',
    label: uiText('components.improvements.944ffb'),
    icon: 'Sparkles',
    category: 'resources',
    path: 'resources/improvements',
    sourcePath: '.agents/improvements/',
  },
  { id: 'general', label: uiText('chat.settings.cfe85a'), icon: 'Settings', category: 'resources', path: 'resources/general', sourcePath: '.agents/' },

  // Workshop
  {
    id: 'workshop-agents',
    label: uiText('components.agents.9930c6'),
    icon: 'Agents',
    category: 'workshop',
    path: 'workshop/agents',
    sourcePath: '.agents/agents/',
  },
  {
    id: 'workshop-agencies',
    label: uiText('components.agencies.24a882'),
    icon: 'Agency',
    category: 'workshop',
    path: 'workshop/agencies',
    sourcePath: '.agents/agencies/',
  },
  {
    id: 'workshop-commands',
    label: uiText('components.commands.0c3e00'),
    icon: 'Terminal',
    category: 'workshop',
    path: 'workshop/commands',
    sourcePath: '.agents/commands/',
  },
  { id: 'workshop-tools', label: 'Tools', icon: 'Tool', category: 'workshop', path: 'workshop/tools', sourcePath: '.agents/tools/' },
];

export function getSectionsForCategory(category: HarnessCategory): HarnessSectionDef[] {
  return HARNESS_SECTIONS.filter((s) => s.category === category);
}

export function findSectionByPath(path: string): HarnessSectionDef | undefined {
  return HARNESS_SECTIONS.find((s) => s.path === path);
}

export function getCategoryForSection(sectionId: string): HarnessCategory | undefined {
  return HARNESS_SECTIONS.find((s) => s.id === sectionId)?.category;
}

/**
 * Resolve the active harness category from a pathname. Shared by the titlebar
 * category switcher and the harness shells so both agree on which segment is
 * active. Falls back to `resources`.
 */
export function resolveHarnessCategoryFromPath(pathname: string): HarnessCategory {
  const pathAfterHarness = pathname.split('/harness/')[1] ?? 'resources/agents';
  if (pathAfterHarness.startsWith('workshop')) return 'workshop';
  const section = HARNESS_SECTIONS.find((s) => s.path === pathAfterHarness);
  return section?.category ?? 'resources';
}

/**
 * Build the canonical harness route for a category. Workshop opens on its agents
 * tab; resources/settings open on their first section.
 */
export function harnessCategoryTarget(projectId: string, category: HarnessCategory): string {
  const base = `/projects/${projectId}/harness`;
  if (category === 'workshop') return `${base}/workshop/agents`;
  const firstSection = getSectionsForCategory(category)[0];
  return firstSection ? `${base}/${firstSection.path}` : `${base}/resources/agents`;
}
