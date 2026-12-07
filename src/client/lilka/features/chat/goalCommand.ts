import { t as uiText } from '@/client/lilka/i18n';

export type GoalControlAction = 'pause' | 'resume' | 'stop' | 'complete' | 'clear';

export type GoalSlashCommand = { kind: 'start'; objective: string } | { kind: 'view' } | { kind: 'control'; action: GoalControlAction } | null;

const GOAL_COMMAND_PATTERN = /^\/goal(?:\s+([\s\S]+))?$/i;

const CONTROL_ACTIONS: Record<string, GoalControlAction | 'view'> = {
  status: 'view',
  estado: 'view',
  pause: 'pause',
  pausar: 'pause',
  pausa: 'pause',
  resume: 'resume',
  retomar: 'resume',
  continuar: 'resume',
  stop: 'stop',
  parar: 'stop',
  complete: 'complete',
  concluir: 'complete',
  concluido: 'complete',
  clear: 'clear',
  limpar: 'clear',
};

function normalizeControl(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

export function parseGoalSlashCommand(input: string): GoalSlashCommand {
  const match = input.trim().match(GOAL_COMMAND_PATTERN);
  if (!match) return null;
  const argument = match[1]?.trim() ?? '';
  if (!argument) return { kind: 'view' };
  const action = CONTROL_ACTIONS[normalizeControl(argument)];
  if (action === 'view') return { kind: 'view' };
  if (action) return { kind: 'control', action };
  return { kind: 'start', objective: argument };
}

export function goalErrorMessage(message: string): string {
  switch (message.trim()) {
    case 'GOAL_REQUIRES_HARNESS_SHARING':
      return uiText('goal.error.harness');
    case 'GOAL_OBJECTIVE_REQUIRED':
      return uiText('goal.error.objectiveRequired');
    case 'GOAL_OBJECTIVE_TOO_LARGE':
      return uiText('goal.error.objectiveTooLarge');
    case 'GOAL_ALREADY_ACTIVE':
      return uiText('goal.error.alreadyActive');
    case 'GOAL_CONTROL_VIA_UI':
      return uiText('goal.error.controlViaUi');
    case 'GOAL_REQUIRES_PROJECT':
      return uiText('goal.error.projectRequired');
    case 'GOAL_REQUIRES_AGENT':
      return uiText('goal.error.agentRequired');
    case 'GOAL_REQUIRES_AGENT_CONVERSATION':
      return uiText('goal.error.agentConversationRequired');
    default:
      return message;
  }
}
