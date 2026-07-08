import type { ProjectWorkspaceTab } from './types';

export const PROJECT_WORKSPACE_TAB_LABELS: Record<ProjectWorkspaceTab, string> = {
  chat: 'Chat',
  code: 'Cowork',
  settings: 'Gerenciar',
  harness: 'Harness',
};

export const PROJECT_SCOPE_LABEL = 'Projeto';
export const PROJECTS_CATALOG_SCOPE_LABEL = 'Catálogo';

export function projectWorkspaceTabLabel(tab: ProjectWorkspaceTab): string {
  return PROJECT_WORKSPACE_TAB_LABELS[tab];
}

export function projectWorkspaceHeading(tab: ProjectWorkspaceTab): string {
  return `${projectWorkspaceTabLabel(tab)} · ${PROJECT_SCOPE_LABEL}`;
}
