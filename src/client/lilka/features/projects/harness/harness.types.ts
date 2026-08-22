export type HarnessCategory = 'overview' | 'resources' | 'workshop' | 'settings';

export interface HarnessCategoryConfig {
  id: HarnessCategory;
  label: string;
  icon: string;
}

export const HARNESS_CATEGORIES: HarnessCategoryConfig[] = [
  { id: 'overview', label: 'Visão geral', icon: 'Home' },
  { id: 'resources', label: 'Recursos', icon: 'Layers' },
  { id: 'workshop', label: 'Workshop', icon: 'Sparkles' },
  { id: 'settings', label: 'Configuração', icon: 'Settings' },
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
  // Overview
  { id: 'overview', label: 'Resumo do projeto', icon: 'FolderOpen', category: 'overview', path: 'overview' },

  // Resources
  { id: 'sharing', label: 'Compartilhamento', icon: 'Share', category: 'resources', path: 'resources/sharing' },
  { id: 'agents', label: 'Agentes vinculados', icon: 'Agents', category: 'resources', path: 'resources/agents' },
  { id: 'agencies', label: 'Agências vinculadas', icon: 'Agency', category: 'resources', path: 'resources/agencies' },
  { id: 'conversations', label: 'Conversas', icon: 'Chat', category: 'resources', path: 'resources/conversations' },
  { id: 'commands', label: 'Comandos', icon: 'Terminal', category: 'resources', path: 'resources/commands' },
  { id: 'memories', label: 'Memórias', icon: 'Brain', category: 'resources', path: 'resources/memories' },
  { id: 'browser', label: 'Sessões Browser', icon: 'Globe', category: 'resources', path: 'resources/browser' },
  { id: 'recordings', label: 'Gravações', icon: 'PlayO', category: 'resources', path: 'resources/recordings' },
  { id: 'triggers', label: 'Triggers', icon: 'Zap', category: 'resources', path: 'resources/triggers' },
  { id: 'improvements', label: 'Melhorias', icon: 'Sparkles', category: 'resources', path: 'resources/improvements' },
  { id: 'workspaces', label: 'Workspaces pendentes', icon: 'GitBranch', category: 'resources', path: 'resources/workspaces' },

  // Workshop
  { id: 'workshop-agents', label: 'Agentes', icon: 'Agents', category: 'workshop', path: 'workshop/agents' },
  { id: 'workshop-agencies', label: 'Agências', icon: 'Agency', category: 'workshop', path: 'workshop/agencies' },
  { id: 'workshop-commands', label: 'Comandos', icon: 'Terminal', category: 'workshop', path: 'workshop/commands' },

  // Settings
  { id: 'general', label: 'Configuração', icon: 'Settings', category: 'settings', path: 'settings/general' },
  { id: 'team', label: 'Equipe e sincronização', icon: 'User', category: 'settings', path: 'settings/team' },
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
