import { t as uiText } from '@/client/lilka/i18n';
export type WorkshopResourceType = 'agents' | 'engines' | 'agencies' | 'commands' | 'tools';

export interface WorkshopResourceTypeConfig {
  id: WorkshopResourceType;
  label: string;
  labelSingular: string;
  icon: string;
}

export const WORKSHOP_RESOURCE_TYPES: WorkshopResourceTypeConfig[] = [
  { id: 'agents', label: uiText('components.agents.9930c6'), labelSingular: uiText('components.agent.354b2d'), icon: 'Agents' },
  { id: 'engines', label: 'Engines', labelSingular: 'Engine', icon: 'Bolt' },
  {
    id: 'agencies',
    label: uiText('components.agencies.24a882'),
    labelSingular: uiText('components.agency.0a20ba'),
    icon: 'Agency',
  },
  {
    id: 'commands',
    label: uiText('components.commands.0c3e00'),
    labelSingular: uiText('components.command.b03980'),
    icon: 'Terminal',
  },
  { id: 'tools', label: 'Tools', labelSingular: 'Tool', icon: 'Tool' },
];

export interface ResourceSectionDef {
  id: string;
  label: string;
  icon: string;
  group?: string;
}

export const AGENT_SECTIONS: ResourceSectionDef[] = [
  { id: 'overview', label: uiText('workshop.overview.d30838'), icon: 'Home', group: uiText('components.general.b6748d') },
  { id: 'prompt', label: 'Prompt', icon: 'Prompt', group: uiText('components.behavior.9d6e76') },
  { id: 'identity', label: uiText('components.identity.75d067'), icon: 'User', group: uiText('components.behavior.9d6e76') },
  { id: 'hooks', label: 'Hooks', icon: 'Bolt', group: uiText('components.behavior.9d6e76') },
  { id: 'runtime', label: 'Execução', icon: 'Bolt', group: uiText('components.behavior.9d6e76') },
  { id: 'capabilities', label: uiText('components.capabilities.a4a9d4'), icon: 'Tool', group: uiText('components.resources.fb7f24') },
  { id: 'executions', label: uiText('console.runs.e5187d'), icon: 'Play', group: 'Runtime' },
];

export const ENGINE_SECTIONS: ResourceSectionDef[] = [{ id: 'overview', label: 'Fluxo', icon: 'Split' }];

export const AGENCY_SECTIONS: ResourceSectionDef[] = [
  { id: 'overview', label: uiText('workshop.overview.d30838'), icon: 'Home', group: uiText('components.general.b6748d') },
  { id: 'details', label: uiText('chat.details.6dd94e'), icon: 'Settings', group: uiText('components.general.b6748d') },
  { id: 'flow', label: uiText('components.workflow.f7cf4e'), icon: 'Split', group: 'Design' },
  {
    id: 'participants',
    label: uiText('components.participants.5bb68a'),
    icon: 'Agents',
    group: 'Design',
  },
  {
    id: 'variables',
    label: uiText('workshop.variables.eea9c8'),
    icon: 'Settings',
    group: uiText('chat.settings.cfe85a'),
  },
  { id: 'rules', label: uiText('components.rules.c3aec1'), icon: 'Flag', group: uiText('chat.settings.cfe85a') },
  { id: 'executions', label: uiText('console.runs.e5187d'), icon: 'Play', group: 'Runtime' },
  { id: 'versions', label: uiText('chat.versions.0529ad'), icon: 'Clock', group: 'Runtime' },
];

export const COMMAND_SECTIONS: ResourceSectionDef[] = [
  { id: 'overview', label: uiText('workshop.overview.d30838'), icon: 'Home', group: uiText('components.general.b6748d') },
  { id: 'trigger', label: 'Trigger', icon: 'Zap', group: uiText('chat.settings.cfe85a') },
  {
    id: 'implementation',
    label: uiText('workshop.implementation.09af8e'),
    icon: 'Code',
    group: uiText('chat.settings.cfe85a'),
  },
  {
    id: 'parameters',
    label: uiText('console.parameters.405e9a'),
    icon: 'Settings',
    group: uiText('chat.settings.cfe85a'),
  },
  { id: 'permissions', label: uiText('workshop.permissions.bed37b'), icon: 'Lock', group: uiText('workshop.security.27a028') },
  { id: 'history', label: uiText('workshop.history.bea29e'), icon: 'Clock', group: 'Runtime' },
];

export const TOOL_SECTIONS: ResourceSectionDef[] = [
  { id: 'overview', label: uiText('workshop.definition.f5f98c'), icon: 'Code', group: uiText('components.general.b6748d') },
  { id: 'test', label: uiText('components.test.25b9d5'), icon: 'Play', group: 'Runtime' },
  { id: 'traces', label: uiText('console.runs.e5187d'), icon: 'Clock', group: 'Runtime' },
  { id: 'revisions', label: uiText('workshop.revisions.76d41b'), icon: 'History', group: 'Runtime' },
  {
    id: 'security',
    label: uiText('workshop.secrets.and.permissions.ab257e'),
    icon: 'Lock',
    group: uiText('workshop.security.27a028'),
  },
];

export function getSectionsForType(type: WorkshopResourceType): ResourceSectionDef[] {
  switch (type) {
    case 'agents':
      return AGENT_SECTIONS;
    case 'engines':
      return ENGINE_SECTIONS;
    case 'agencies':
      return AGENCY_SECTIONS;
    case 'commands':
      return COMMAND_SECTIONS;
    case 'tools':
      return TOOL_SECTIONS;
  }
}

export type SaveStatus = 'saved' | 'saving' | 'dirty' | 'error';
