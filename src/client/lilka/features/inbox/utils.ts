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
]);

/**
 * @typedef {object} NotificationMetadata
 * @property {IconName} icon - Ícone a ser usado para representar o tipo de notificação.
 * @property {string} label - Rótulo exibido para o tipo de notificação.
 */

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
