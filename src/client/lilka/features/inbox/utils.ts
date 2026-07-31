/**
 * @module InboxUtils
 * @description Funções puras e utilitários para o domínio de Notificações.
 */

import { type IconName } from '@/client/lilka/components/atoms/Icon';

// O tipo de metadados corresponde ao tipo do servidor (snake_case).
export const NOTIFICATION_TYPE_META = new Map<string, { icon: IconName; label: string }>([
  ['task_completed', { icon: 'Check', label: 'Task concluída' }],
  ['task_failed', { icon: 'X', label: 'Task falhou' }],
  ['trigger_failed', { icon: 'Zap', label: 'Trigger falhou' }],
  ['agent_message', { icon: 'Prompt', label: 'Mensagem do agente' }],
  ['improvement_proposal', { icon: 'Sparkles', label: 'Proposta de melhoria' }],
  ['agency_completed', { icon: 'Agency', label: 'Agência concluída' }],
  ['task_report_ready', { icon: 'File', label: 'Relatório pronto' }],
]);

export type NotificationMetadata = { icon: IconName; label: string };

/**
 * Obtém os metadados de uma notificação com base no seu tipo.
 * @param {string} type - O tipo da notificação (ex: 'task_completed').
 * @returns {NotificationMetadata} Os metadados ou um padrão.
 */
export function notificationMeta(type: string): NotificationMetadata {
  return NOTIFICATION_TYPE_META.get(type) ?? { icon: 'Bell', label: 'Notificação' };
}

/**
 * Calcula uma representação de tempo legível para um timestamp.
 * @param {string} dateString - A data da notificação em formato string ISO.
 * @returns {string} Tempo relativo (ex: 'agora', '3h', '2d').
 */
export function relativeTime(dateString: string): string {
  const diff = Date.now() - new Date(dateString).getTime();
  const mins = Math.floor(diff / 60000);

  if (mins < 1) return 'agora';
  if (mins < 60) return `${mins}min`;

  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;

  return `${Math.floor(hrs / 24)}d`;
}

export type NotificationMetadataChip = {
  key: string;
  label: string;
  value: string;
};

function readMetadataString(metadata: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readMetadataStringArray(metadata: Record<string, unknown> | null | undefined, key: string): string[] {
  const value = metadata?.[key];
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function shortId(id: string): string {
  return `t_${id.slice(0, 6)}`;
}

/**
 * Extrai chips legíveis a partir dos metadados estruturados da notificação.
 */
export function notificationMetadataChips(type: string, metadata: Record<string, unknown> | null | undefined): NotificationMetadataChip[] {
  if (!metadata) return [];

  const chips: NotificationMetadataChip[] = [];
  const taskId = readMetadataString(metadata, 'taskId');
  const agencyId = readMetadataString(metadata, 'agencyId');
  const agencyName = readMetadataString(metadata, 'agencyName');
  const worktreeBranch = readMetadataString(metadata, 'worktreeBranch');
  const worktreeHeadSha = readMetadataString(metadata, 'worktreeHeadSha');
  const worktreePersistedAt = readMetadataString(metadata, 'worktreePersistedAt');
  const worktreeCompletionAction = readMetadataString(metadata, 'worktreeCompletionAction');
  const proposalId = readMetadataString(metadata, 'proposalId');
  const spawnedTaskIds = readMetadataStringArray(metadata, 'spawnedTaskIds');

  if (agencyName) chips.push({ key: 'agencyName', label: 'Agência', value: agencyName });
  if (taskId) chips.push({ key: 'taskId', label: 'Task', value: shortId(taskId) });
  if (agencyId && !agencyName) chips.push({ key: 'agencyId', label: 'Agência ID', value: shortId(agencyId) });
  if (worktreeBranch) chips.push({ key: 'worktreeBranch', label: 'Branch', value: worktreeBranch });
  if (worktreeHeadSha) chips.push({ key: 'worktreeHeadSha', label: 'Commit', value: worktreeHeadSha.slice(0, 8) });
  if (worktreePersistedAt) {
    const date = new Date(worktreePersistedAt);
    if (!Number.isNaN(date.getTime())) {
      chips.push({
        key: 'worktreePersistedAt',
        label: 'Persistido',
        value: new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date),
      });
    }
  }
  if (worktreeCompletionAction && worktreeCompletionAction !== 'none') {
    const actionLabels: Record<string, string> = {
      merge_local: 'Merge local',
      open_pr: 'Abrir PR',
    };
    chips.push({ key: 'worktreeCompletionAction', label: 'Pós-exec', value: actionLabels[worktreeCompletionAction] ?? worktreeCompletionAction });
  }
  if (spawnedTaskIds.length > 0) {
    chips.push({
      key: 'spawnedTaskIds',
      label: spawnedTaskIds.length === 1 ? 'Task criada' : 'Tasks criadas',
      value: spawnedTaskIds.map(shortId).join(', '),
    });
  }
  if (proposalId) chips.push({ key: 'proposalId', label: 'Proposta', value: shortId(proposalId) });

  if (type === 'task_report_ready' && chips.length === 0 && taskId) {
    chips.push({ key: 'taskId', label: 'Task', value: shortId(taskId) });
  }

  return chips;
}
