import type { PanelType } from './WorkspaceContext';

const WORKSPACE_PANEL_COMPONENTS = {
  AGENCY_DASHBOARD: 'AgenciesDashboard',
  AGENCIES_DASHBOARD: 'AgenciesDashboard',
  SKILLS: 'SkillsDashboard',
  AGENTS_DASHBOARD: 'AgentsDashboard',
  CREATE_AGENT: 'CreateAgentPage',
  CREATE_AGENCY: 'CreateAgencyPage',
  AGENCY_DETAIL: 'AgencyDetailPage',
  COMMANDS_DASHBOARD: 'CommandsDashboard',
  CREATE_COMMAND: 'CreateCommandPage',
  EDIT_COMMAND: 'CreateCommandPage',
  AGENT_DETAIL: 'AgentDetailPage',
  TASKS_DASHBOARD: 'TasksDashboard',
  TRIGGERS_DASHBOARD: 'TriggersDashboard',
  TRIGGER_DETAIL: 'TriggerDetailPage',
  FILE_BROWSER: 'FileBrowser',
  SKILL_DETAIL: 'SkillDetailPage',
  ONLINE_SKILL_DETAIL: 'OnlineSkillDetailPage',
  USER_PROFILE: 'UserProfilePage',
} as const satisfies Record<PanelType, string>;

export function resolveWorkspacePanel(panel: PanelType): string {
  return WORKSPACE_PANEL_COMPONENTS[panel] ?? 'AgentsDashboard';
}
