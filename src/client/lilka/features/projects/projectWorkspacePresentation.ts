import { t as uiText } from '@/client/lilka/i18n';
import type { ProjectWorkspaceTab } from './types';

export const PROJECT_WORKSPACE_TAB_LABELS: Record<ProjectWorkspaceTab, string> = {
  work: 'Work',
  harness: 'Harness',
};

export const PROJECT_SCOPE_LABEL = uiText('console.project.a29580');

export function projectWorkspaceTabLabel(tab: ProjectWorkspaceTab): string {
  return PROJECT_WORKSPACE_TAB_LABELS[tab];
}

export function projectWorkspaceHeading(tab: ProjectWorkspaceTab): string {
  return `${projectWorkspaceTabLabel(tab)} · ${PROJECT_SCOPE_LABEL}`;
}
