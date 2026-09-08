export type WorkshopResourceType = 'agents' | 'agencies' | 'commands' | 'tools';

export interface WorkshopResourceTypeConfig {
  id: WorkshopResourceType;
  label: string;
  labelSingular: string;
  icon: string;
}

export const WORKSHOP_RESOURCE_TYPES: WorkshopResourceTypeConfig[] = [
  { id: 'agents', label: 'Agentes', labelSingular: 'Agente', icon: 'Agents' },
  {
    id: 'agencies',
    label: 'Agências',
    labelSingular: 'Agência',
    icon: 'Agency',
  },
  {
    id: 'commands',
    label: 'Comandos',
    labelSingular: 'Comando',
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
  { id: 'overview', label: 'Visão geral', icon: 'Home', group: 'Geral' },
  { id: 'prompt', label: 'Prompt', icon: 'Prompt', group: 'Comportamento' },
  { id: 'identity', label: 'Identidade', icon: 'User', group: 'Comportamento' },
  { id: 'capabilities', label: 'Capacidades', icon: 'Tool', group: 'Recursos' },
  { id: 'executions', label: 'Execuções', icon: 'Play', group: 'Runtime' },
];

export const AGENCY_SECTIONS: ResourceSectionDef[] = [
  { id: 'overview', label: 'Visão geral', icon: 'Home', group: 'Geral' },
  { id: 'details', label: 'Detalhes', icon: 'Settings', group: 'Geral' },
  { id: 'flow', label: 'Fluxo', icon: 'Split', group: 'Design' },
  {
    id: 'participants',
    label: 'Participantes',
    icon: 'Agents',
    group: 'Design',
  },
  {
    id: 'variables',
    label: 'Variáveis',
    icon: 'Settings',
    group: 'Configuração',
  },
  { id: 'rules', label: 'Regras', icon: 'Flag', group: 'Configuração' },
  { id: 'executions', label: 'Execuções', icon: 'Play', group: 'Runtime' },
  { id: 'versions', label: 'Versões', icon: 'Clock', group: 'Runtime' },
];

export const COMMAND_SECTIONS: ResourceSectionDef[] = [
  { id: 'overview', label: 'Visão geral', icon: 'Home', group: 'Geral' },
  { id: 'trigger', label: 'Trigger', icon: 'Zap', group: 'Configuração' },
  {
    id: 'implementation',
    label: 'Implementação',
    icon: 'Code',
    group: 'Configuração',
  },
  {
    id: 'parameters',
    label: 'Parâmetros',
    icon: 'Settings',
    group: 'Configuração',
  },
  { id: 'permissions', label: 'Permissões', icon: 'Lock', group: 'Segurança' },
  { id: 'history', label: 'Histórico', icon: 'Clock', group: 'Runtime' },
];

export const TOOL_SECTIONS: ResourceSectionDef[] = [
  { id: 'overview', label: 'Definição', icon: 'Code', group: 'Geral' },
  { id: 'test', label: 'Testar', icon: 'Play', group: 'Runtime' },
  { id: 'traces', label: 'Execuções', icon: 'Clock', group: 'Runtime' },
  { id: 'revisions', label: 'Revisões', icon: 'History', group: 'Runtime' },
  {
    id: 'security',
    label: 'Secrets e permissões',
    icon: 'Lock',
    group: 'Segurança',
  },
];

export function getSectionsForType(type: WorkshopResourceType): ResourceSectionDef[] {
  switch (type) {
    case 'agents':
      return AGENT_SECTIONS;
    case 'agencies':
      return AGENCY_SECTIONS;
    case 'commands':
      return COMMAND_SECTIONS;
    case 'tools':
      return TOOL_SECTIONS;
  }
}

export type SaveStatus = 'saved' | 'saving' | 'dirty' | 'error';
