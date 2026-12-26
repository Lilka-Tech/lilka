import { t as uiText } from '@/client/lilka/i18n';

export type HarnessCategory = 'resources';

export type HarnessSidebarGroupId = 'orchestration' | 'context-memory' | 'extensions' | 'operations';

export interface HarnessSidebarGroupConfig {
  id: HarnessSidebarGroupId;
  label: string;
}

export const HARNESS_SIDEBAR_GROUPS: readonly HarnessSidebarGroupConfig[] = [
  { id: 'orchestration', label: uiText('harness.group.orchestration') },
  { id: 'context-memory', label: uiText('harness.group.contextMemory') },
  { id: 'extensions', label: uiText('harness.group.extensions') },
  { id: 'operations', label: uiText('harness.group.operations') },
];

export interface HarnessCategoryConfig {
  id: HarnessCategory;
  label: string;
  icon: string;
}

export const HARNESS_CATEGORIES: HarnessCategoryConfig[] = [
  {
    id: 'resources',
    label: uiText('components.resources.fb7f24'),
    icon: 'Layers',
  },
];

export interface HarnessSectionDef {
  id: string;
  label: string;
  icon: string;
  category: HarnessCategory;
  /** Route segment appended after `/harness/`. */
  path: string;
  /** Where this resource lives inside the project's portable `.agents/` root. */
  sourcePath?: string;
  /** Sidebar grouping for main sections. */
  group?: HarnessSidebarGroupId;
  /** Sidebar placement; non-countable settings items pin to the bottom footer. */
  placement?: 'main' | 'bottom';
}

export const HARNESS_SECTIONS: HarnessSectionDef[] = [
  {
    id: 'agents',
    label: uiText('components.agents.9930c6'),
    icon: 'Agents',
    category: 'resources',
    path: 'resources/agents',
    sourcePath: '.agents/agents/',
    group: 'orchestration',
  },
  {
    id: 'lines',
    label: 'Lines',
    icon: 'Agency',
    category: 'resources',
    path: 'resources/lines',
    sourcePath: '.agents/lines/',
    group: 'orchestration',
  },
  {
    id: 'tasks',
    label: uiText('projects.tasks.and.runs.1c0514'),
    icon: 'Check',
    category: 'resources',
    path: 'resources/tasks',
    sourcePath: '.agents/tasks/',
    group: 'orchestration',
  },
  {
    id: 'conversations',
    label: uiText('components.conversations.86d0e6'),
    icon: 'Chat',
    category: 'resources',
    path: 'resources/conversations',
    sourcePath: '.agents/conversations/',
    group: 'orchestration',
  },
  {
    id: 'memories',
    label: uiText('projects.memories.51bd01'),
    icon: 'Brain',
    category: 'resources',
    path: 'resources/memories',
    sourcePath: '.agents/memories/',
    group: 'context-memory',
  },
  {
    id: 'knowledge',
    label: 'Knowledge',
    icon: 'Sparkles',
    category: 'resources',
    path: 'resources/knowledge',
    sourcePath: '.agents/knowledges/',
    group: 'context-memory',
  },
  {
    id: 'commands',
    label: uiText('components.commands.0c3e00'),
    icon: 'Terminal',
    category: 'resources',
    path: 'resources/commands',
    sourcePath: '.agents/commands/',
    group: 'context-memory',
  },
  {
    id: 'skills',
    label: 'Skills',
    icon: 'Sparkles',
    category: 'resources',
    path: 'resources/skills',
    sourcePath: '.agents/skills/',
    group: 'extensions',
  },
  {
    id: 'hooks',
    label: uiText('hooks.dotagents.title'),
    icon: 'Zap',
    category: 'resources',
    path: 'resources/hooks',
    sourcePath: '.agents/hooks/',
    group: 'extensions',
  },
  {
    id: 'tools',
    label: 'Tools',
    icon: 'Tool',
    category: 'resources',
    path: 'resources/tools',
    sourcePath: '.agents/tools/',
    group: 'extensions',
  },
  {
    id: 'secrets',
    label: uiText('secrets.harness.section.label.2b7e51'),
    icon: 'Lock',
    category: 'resources',
    path: 'resources/secrets',
    sourcePath: '.agents/.env',
    group: 'operations',
  },
  {
    id: 'triggers',
    label: 'Triggers',
    icon: 'Zap',
    category: 'resources',
    path: 'resources/triggers',
    sourcePath: '.agents/triggers/',
    group: 'operations',
  },
  {
    id: 'recordings',
    label: uiText('components.recordings.af7ab8'),
    icon: 'PlayO',
    category: 'resources',
    path: 'resources/recordings',
    sourcePath: '.agents/recordings/',
    group: 'operations',
  },
  {
    id: 'improvements',
    label: uiText('components.improvements.944ffb'),
    icon: 'Sparkles',
    category: 'resources',
    path: 'resources/improvements',
    sourcePath: '.agents/improvements/',
    group: 'operations',
  },
  {
    id: 'browser',
    label: uiText('browser.profile.sectionLabel'),
    icon: 'Web',
    category: 'resources',
    path: 'resources/browser',
    group: 'operations',
  },
  {
    id: 'general',
    label: uiText('chat.settings.cfe85a'),
    icon: 'Settings',
    category: 'resources',
    path: 'resources/general',
    sourcePath: '.agents/',
    placement: 'bottom',
  },
];

const MASTER_DETAIL_SECTION_IDS = new Set(['agents', 'lines', 'commands', 'tools', 'hooks', 'skills', 'knowledge']);

export function isEditableMasterDetailSection(sectionId: string): boolean {
  return MASTER_DETAIL_SECTION_IDS.has(sectionId);
}

export function getSectionsForCategory(category: HarnessCategory): HarnessSectionDef[] {
  return HARNESS_SECTIONS.filter((s) => s.category === category);
}

export function findSectionByPath(path: string): HarnessSectionDef | undefined {
  return HARNESS_SECTIONS.find((s) => s.path === path);
}

export function getCategoryForSection(sectionId: string): HarnessCategory | undefined {
  return HARNESS_SECTIONS.find((s) => s.id === sectionId)?.category;
}

export function resolveHarnessCategoryFromPath(_pathname: string): HarnessCategory {
  return 'resources';
}

export function harnessCategoryTarget(projectId: string, category: HarnessCategory = 'resources'): string {
  const base = `/projects/${projectId}/harness`;
  const firstSection = getSectionsForCategory(category)[0];
  return firstSection ? `${base}/${firstSection.path}` : `${base}/resources/agents`;
}
