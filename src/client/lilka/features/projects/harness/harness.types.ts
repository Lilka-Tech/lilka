import { t as uiText } from '@/client/lilka/i18n';
export type HarnessCategory = 'resources' | 'workshop' | 'settings';

export interface HarnessCategoryConfig {
  id: HarnessCategory;
  label: string;
  icon: string;
}

export const HARNESS_CATEGORIES: HarnessCategoryConfig[] = [
  { id: 'resources', label: uiText('components.resources.fb7f24'), icon: 'Layers' },
  { id: 'workshop', label: 'Workshop', icon: 'Sparkles' },
  { id: 'settings', label: uiText('chat.settings.cfe85a'), icon: 'Settings' },
];

export interface HarnessSectionDef {
  id: string;
  label: string;
  icon: string;
  category: HarnessCategory;
  /** Route segment appended after the category. */
  path: string;
}

export const HARNESS_SECTIONS: HarnessSectionDef[] = [
  // Resources
  { id: 'agents', label: uiText('projects.linked.agents.1e2a03'), icon: 'Agents', category: 'resources', path: 'resources/agents' },
  { id: 'agencies', label: uiText('projects.linked.agencies.d20415'), icon: 'Agency', category: 'resources', path: 'resources/agencies' },
  { id: 'tasks', label: uiText('projects.tasks.and.runs.1c0514'), icon: 'Check', category: 'resources', path: 'resources/tasks' },
  { id: 'conversations', label: uiText('components.conversations.86d0e6'), icon: 'Chat', category: 'resources', path: 'resources/conversations' },
  { id: 'commands', label: uiText('components.commands.0c3e00'), icon: 'Terminal', category: 'resources', path: 'resources/commands' },
  { id: 'memories', label: uiText('projects.memories.51bd01'), icon: 'Brain', category: 'resources', path: 'resources/memories' },
  { id: 'guides', label: 'Guides', icon: 'Book', category: 'resources', path: 'resources/guides' },
  { id: 'skills', label: 'Skills', icon: 'Sparkles', category: 'resources', path: 'resources/skills' },
  { id: 'chronicles', label: uiText('projects.harness.chronicles.a1b2dd'), icon: 'Book', category: 'resources', path: 'resources/chronicles' },
  { id: 'knowledge', label: 'Knowledge', icon: 'Sparkles', category: 'resources', path: 'resources/knowledge' },
  { id: 'secrets', label: uiText('secrets.harness.section.label.2b7e51'), icon: 'Lock', category: 'resources', path: 'resources/secrets' },
  { id: 'recordings', label: uiText('components.recordings.af7ab8'), icon: 'PlayO', category: 'resources', path: 'resources/recordings' },
  { id: 'triggers', label: 'Triggers', icon: 'Zap', category: 'resources', path: 'resources/triggers' },
  { id: 'improvements', label: uiText('components.improvements.944ffb'), icon: 'Sparkles', category: 'resources', path: 'resources/improvements' },

  // Workshop
  { id: 'workshop-agents', label: uiText('components.agents.9930c6'), icon: 'Agents', category: 'workshop', path: 'workshop/agents' },
  { id: 'workshop-agencies', label: uiText('components.agencies.24a882'), icon: 'Agency', category: 'workshop', path: 'workshop/agencies' },
  { id: 'workshop-commands', label: uiText('components.commands.0c3e00'), icon: 'Terminal', category: 'workshop', path: 'workshop/commands' },

  // Settings
  { id: 'general', label: uiText('chat.settings.cfe85a'), icon: 'Settings', category: 'settings', path: 'settings/general' },
  { id: 'system-one', label: uiText('projects.harness.systemOne.section.label'), icon: 'Bolt', category: 'settings', path: 'settings/system-one' },
  { id: 'hooks', label: 'Hooks', icon: 'Bolt', category: 'settings', path: 'settings/hooks' },
  { id: 'subscription', label: uiText('subscription.section.label.a1f200'), icon: 'Sparkles', category: 'settings', path: 'settings/subscription' },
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
  if (pathAfterHarness.startsWith('settings/')) return 'settings';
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
