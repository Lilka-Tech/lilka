import { t as uiText } from '@/client/lilka/i18n';
/**
 * @module InboxUtils
 * @description Funções puras e utilitários para o domínio de Notificações.
 */

import { type IconName } from '@/client/lilka/components/atoms/Icon';

// O tipo de metadados corresponde ao tipo do servidor (snake_case).
export const NOTIFICATION_TYPE_META = new Map<string, { icon: IconName; label: string }>([
  ['conversation_reply', { icon: 'Chat', label: uiText('notifications.type.conversationReply') }],
  ['needs_attention', { icon: 'TriangleAlert', label: uiText('notifications.type.needsAttention') }],
  ['agent_message', { icon: 'Prompt', label: uiText('inbox.agent.message.e5adc9') }],
  ['task_completed', { icon: 'CircleCheck', label: uiText('inbox.task.completed.99cb53') }],
  ['task_failed', { icon: 'CircleX', label: uiText('components.task.failed.d1e46a') }],
  ['agency_completed', { icon: 'Agency', label: uiText('inbox.agency.completed.1a7d81') }],
  ['agency_failed', { icon: 'CircleX', label: uiText('notifications.type.agencyFailed') }],
  ['human_gate_pending', { icon: 'User', label: uiText('notifications.type.humanGatePending') }],
  ['trigger_failed', { icon: 'TriangleAlert', label: uiText('components.trigger.failed.d8214a') }],
  ['eval_proposal', { icon: 'Sparkles', label: uiText('evals.notification.proposal') }],
  ['eval_awaiting_approval', { icon: 'Sparkles', label: uiText('evals.notification.awaitingApproval') }],
  ['eval_run_failed', { icon: 'TriangleAlert', label: uiText('evals.notification.runFailed') }],
  ['task_report_ready', { icon: 'File', label: uiText('inbox.report.ready.906fe4') }],
]);

export type NotificationMetadata = { icon: IconName; label: string };

/**
 * Obtém os metadados de uma notificação com base no seu tipo.
 * @param {string} type - O tipo da notificação (ex: 'task_completed').
 * @returns {NotificationMetadata} Os metadados ou um padrão.
 */
export function notificationMeta(type: string): NotificationMetadata {
  return NOTIFICATION_TYPE_META.get(type) ?? { icon: 'Bell', label: uiText('inbox.notification.530aa5') };
}

/**
 * Calcula uma representação de tempo legível para um timestamp.
 * @param {string} dateString - A data da notificação em formato string ISO.
 * @returns {string} Tempo relativo (ex: 'agora', '3h', '2d').
 */
export function relativeTime(dateString: string): string {
  const diff = Date.now() - new Date(dateString).getTime();
  const mins = Math.floor(diff / 60000);

  if (mins < 1) return uiText('components.now.39a44d');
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
  const stepName = readMetadataString(metadata, 'stepName');
  const proposalId = readMetadataString(metadata, 'proposalId');
  const spawnedTaskIds = readMetadataStringArray(metadata, 'spawnedTaskIds');

  if (agencyName) chips.push({ key: 'agencyName', label: uiText('components.agency.0a20ba'), value: agencyName });
  if (stepName) chips.push({ key: 'stepName', label: 'Station', value: stepName });
  if (taskId) chips.push({ key: 'taskId', label: 'Task', value: shortId(taskId) });
  if (agencyId && !agencyName) chips.push({ key: 'agencyId', label: uiText('inbox.agency.id.667136'), value: shortId(agencyId) });
  if (spawnedTaskIds.length > 0) {
    chips.push({
      key: 'spawnedTaskIds',
      label: spawnedTaskIds.length === 1 ? uiText('components.task.created.0b161f') : uiText('components.tasks.created.1d3dc1'),
      value: spawnedTaskIds.map(shortId).join(', '),
    });
  }
  if (proposalId) chips.push({ key: 'proposalId', label: uiText('components.proposal.654e1e'), value: shortId(proposalId) });

  if (type === 'task_report_ready' && chips.length === 0 && taskId) {
    chips.push({ key: 'taskId', label: 'Task', value: shortId(taskId) });
  }

  return chips;
}

/** Compact inline summary for notification rows (values only). */
export function notificationMetadataLine(chips: NotificationMetadataChip[]): string | null {
  if (chips.length === 0) return null;
  return chips.map((chip) => chip.value).join(' · ');
}
