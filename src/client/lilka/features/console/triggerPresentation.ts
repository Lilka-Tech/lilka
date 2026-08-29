import type { IconName } from '@/client/lilka/components/atoms/Icon';
import type { TriggerResponse } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

export type TriggerPresentationType = TriggerType;

const TYPE_ORDER: TriggerPresentationType[] = [
  TriggerType.FILE_WATCH,
  TriggerType.CRON,
  TriggerType.IDLE,
  TriggerType.AGENCY_TASK_COMPLETE,
  TriggerType.RECORDING_COMPLETE,
  TriggerType.AGENT_RESPONSE_COMPLETE,
  TriggerType.CONVERSATION_END,
  TriggerType.TASK_COMPLETE,
  TriggerType.ERROR_DETECTED,
];

const EVENT_TYPES = new Set<TriggerPresentationType>([
  TriggerType.CONVERSATION_END,
  TriggerType.AGENT_RESPONSE_COMPLETE,
  TriggerType.TASK_COMPLETE,
  TriggerType.ERROR_DETECTED,
  TriggerType.RECORDING_COMPLETE,
]);

const SYSTEM_EVENT_TYPES = new Set<TriggerPresentationType>([TriggerType.CONVERSATION_END, TriggerType.TASK_COMPLETE, TriggerType.ERROR_DETECTED]);

export type TriggerIssue = {
  severity: 'error' | 'warning';
  message: string;
};

export type TriggerTargetLookup = {
  agencyNameById: Map<string, string>;
  agentNameById: Map<string, string>;
};

export function isEventTriggerType(type: string): boolean {
  return EVENT_TYPES.has(type as TriggerPresentationType);
}

export function isSystemEventTriggerType(type: string): boolean {
  return SYSTEM_EVENT_TYPES.has(type as TriggerPresentationType);
}

export function isEditableTriggerType(type: string): boolean {
  return (
    type === TriggerType.FILE_WATCH ||
    type === TriggerType.CRON ||
    type === TriggerType.AGENT_RESPONSE_COMPLETE ||
    type === TriggerType.RECORDING_COMPLETE ||
    type === TriggerType.IDLE ||
    type === TriggerType.AGENCY_TASK_COMPLETE
  );
}

export function triggerTypeLabel(type: string): string {
  switch (type) {
    case TriggerType.CRON:
      return 'Cron';
    case TriggerType.IDLE:
      return 'Inatividade';
    case TriggerType.AGENCY_TASK_COMPLETE:
      return 'Task de agência';
    case TriggerType.RECORDING_COMPLETE:
      return 'Gravação finalizada';
    case TriggerType.AGENT_RESPONSE_COMPLETE:
      return 'Resposta do agente';
    case TriggerType.CONVERSATION_END:
      return 'Fim de conversa';
    case TriggerType.TASK_COMPLETE:
      return 'Tarefa concluída';
    case TriggerType.ERROR_DETECTED:
      return 'Erro detectado';
    default:
      return 'Arquivo/Pasta';
  }
}

export function triggerTypeSectionLabel(type: string): string {
  return triggerTypeLabel(type);
}

export function triggerTypeIcon(type: string): IconName {
  switch (type) {
    case TriggerType.CRON:
      return 'Clock';
    case TriggerType.IDLE:
      return 'Moon';
    case TriggerType.AGENCY_TASK_COMPLETE:
      return 'Layers';
    case TriggerType.RECORDING_COMPLETE:
      return 'Film';
    case TriggerType.AGENT_RESPONSE_COMPLETE:
      return 'Chat';
    case TriggerType.CONVERSATION_END:
      return 'Chat';
    case TriggerType.TASK_COMPLETE:
      return 'Check';
    case TriggerType.ERROR_DETECTED:
      return 'Flag';
    default:
      return 'Folder';
  }
}

export function triggerDisplayName(trigger: TriggerResponse): string {
  return trigger.name?.trim() || triggerTypeLabel(trigger.type);
}

export function getTriggerIssues(trigger: TriggerResponse, lookup: TriggerTargetLookup): TriggerIssue[] {
  const issues: TriggerIssue[] = [];

  if (trigger.type === TriggerType.FILE_WATCH) {
    if (!trigger.folderPath?.trim()) {
      issues.push({ severity: 'error', message: 'Caminho de arquivo ou pasta não definido.' });
    }
    if (!trigger.agencyId) {
      issues.push({ severity: 'error', message: 'Nenhuma agência vinculada.' });
    } else if (!lookup.agencyNameById.has(trigger.agencyId)) {
      issues.push({ severity: 'error', message: 'Agência vinculada não encontrada.' });
    }
    return issues;
  }

  if (trigger.type === TriggerType.CRON) {
    if (!trigger.cronExpression?.trim()) {
      issues.push({ severity: 'error', message: 'Expressão cron não definida.' });
    }

    const hasConversation = Boolean(trigger.conversationId);
    const hasAgency = Boolean(trigger.agencyId);
    const hasAgent = Boolean(trigger.agentId);

    if (!hasConversation && !hasAgency && !hasAgent) {
      issues.push({ severity: 'error', message: 'Nenhum destino vinculado (agência, agente ou conversa).' });
    }

    if (hasAgency && trigger.agencyId && !lookup.agencyNameById.has(trigger.agencyId)) {
      issues.push({ severity: 'error', message: 'Agência vinculada não encontrada.' });
    }

    if (hasAgent && trigger.agentId && !lookup.agentNameById.has(trigger.agentId)) {
      issues.push({ severity: 'error', message: 'Agente vinculado não encontrado.' });
    }

    if (hasConversation && !hasAgent) {
      issues.push({ severity: 'warning', message: 'Conversa vinculada sem agente explícito — o agente será resolvido na execução.' });
    }

    return issues;
  }

  if (trigger.type === TriggerType.IDLE) {
    if (!trigger.idleDuration?.trim()) {
      issues.push({ severity: 'error', message: 'Tempo de inatividade não definido.' });
    } else if (!/^\d+[mhd]$/.test(trigger.idleDuration)) {
      issues.push({ severity: 'error', message: 'Formato de duração inválido (use 30m, 2h, ou 1d).' });
    }
    if (!trigger.agencyId) {
      issues.push({ severity: 'error', message: 'Nenhuma agência vinculada.' });
    } else if (!lookup.agencyNameById.has(trigger.agencyId)) {
      issues.push({ severity: 'error', message: 'Agência vinculada não encontrada.' });
    }
    return issues;
  }

  if (trigger.type === TriggerType.AGENCY_TASK_COMPLETE) {
    if (!trigger.sourceAgencyId) {
      issues.push({ severity: 'error', message: 'Nenhuma agência monitorada definida.' });
    } else if (!lookup.agencyNameById.has(trigger.sourceAgencyId)) {
      issues.push({ severity: 'error', message: 'Agência monitorada não encontrada.' });
    }
    if (!trigger.agencyId) {
      issues.push({ severity: 'error', message: 'Nenhuma agência executada definida.' });
    } else if (!lookup.agencyNameById.has(trigger.agencyId)) {
      issues.push({ severity: 'error', message: 'Agência executada não encontrada.' });
    }
    return issues;
  }

  const hasAgency = Boolean(trigger.agencyId);
  const hasAgent = Boolean(trigger.agentId);

  if (!hasAgency && !hasAgent) {
    issues.push({ severity: 'error', message: 'Nenhum destino vinculado (agência ou agente).' });
  }

  if (hasAgency && trigger.agencyId && !lookup.agencyNameById.has(trigger.agencyId)) {
    issues.push({ severity: 'error', message: 'Agência vinculada não encontrada.' });
  }

  if (hasAgent && trigger.agentId && !lookup.agentNameById.has(trigger.agentId)) {
    issues.push({ severity: 'error', message: 'Agente vinculado não encontrado.' });
  }

  return issues;
}

export function isTriggerIncomplete(trigger: TriggerResponse, lookup: TriggerTargetLookup): boolean {
  return getTriggerIssues(trigger, lookup).some((issue) => issue.severity === 'error');
}

export function getTriggerExecutionBlockers(trigger: TriggerResponse, lookup: TriggerTargetLookup): string[] {
  const blockers: string[] = [];

  if (!trigger.isActive) {
    blockers.push('Trigger pausado manualmente.');
  }

  for (const issue of getTriggerIssues(trigger, lookup)) {
    if (issue.severity === 'error') blockers.push(issue.message);
  }

  return blockers;
}

export function isTriggerExecutable(trigger: TriggerResponse, lookup: TriggerTargetLookup): boolean {
  return getTriggerExecutionBlockers(trigger, lookup).length === 0;
}

export function getPauseReason(trigger: TriggerResponse, lookup: TriggerTargetLookup): string | null {
  if (!trigger.isActive) {
    return 'Pausado manualmente — novos disparos estão desativados até reativar o trigger.';
  }

  const blockers = getTriggerExecutionBlockers(trigger, lookup).filter((blocker) => blocker !== 'Trigger pausado manualmente.');
  if (blockers.length === 0) return null;

  return `Ativo, mas não disparará: ${blockers.join(' ')}`;
}

export function getTriggerExecutionStatus(trigger: TriggerResponse, lookup: TriggerTargetLookup): string {
  if (!trigger.isActive) {
    return 'Não executará enquanto estiver pausado.';
  }

  const blockers = getTriggerExecutionBlockers(trigger, lookup);
  if (blockers.length > 0) {
    return `Não executará: ${blockers.join(' ')}`;
  }

  return 'Pronto para disparar quando a condição for atendida.';
}

export function triggerTargetLabel(trigger: TriggerResponse, lookup: TriggerTargetLookup): string {
  if (trigger.conversationId) {
    const agentName = trigger.agentId ? lookup.agentNameById.get(trigger.agentId) : null;
    if (agentName) return `Conversa · ${agentName}`;
    return 'Conversa vinculada';
  }

  if (trigger.agentId) {
    return lookup.agentNameById.get(trigger.agentId) ?? 'Agente não encontrado';
  }

  if (trigger.agencyId) {
    return lookup.agencyNameById.get(trigger.agencyId) ?? 'Agência não encontrada';
  }

  return 'Não vinculado';
}

export function triggerDescription(
  trigger: Pick<TriggerResponse, 'type' | 'cronExpression' | 'folderPath' | 'watchForAdditions' | 'watchForModifications'>,
): string {
  if (trigger.type === TriggerType.IDLE) return `Sem mensagens por ${(trigger as TriggerResponse).idleDuration ?? 'tempo não definido'}`;
  if (trigger.type === TriggerType.AGENCY_TASK_COMPLETE) return 'Quando task da agência monitorada finalizar';
  if (trigger.type === TriggerType.RECORDING_COMPLETE) return 'Ao finalizar e salvar uma gravação';
  if (trigger.type === TriggerType.AGENT_RESPONSE_COMPLETE) return 'Imediatamente após o agente terminar de responder';
  if (trigger.type === TriggerType.CONVERSATION_END) return 'Quando uma conversa termina';
  if (trigger.type === TriggerType.TASK_COMPLETE) return 'Quando uma tarefa é concluída';
  if (trigger.type === TriggerType.ERROR_DETECTED) return 'Quando um erro é detectado';
  if (trigger.type === TriggerType.CRON) return trigger.cronExpression?.trim() || 'Cron não definido';
  if (trigger.watchForAdditions && trigger.watchForModifications) {
    return `Adição ou edição em ${trigger.folderPath?.trim() || 'pasta não definida'}`;
  }
  return `Edição em ${trigger.folderPath?.trim() || 'arquivo/pasta não definido'}`;
}

export function groupTriggersByType(triggers: TriggerResponse[]): Array<{ type: TriggerPresentationType; triggers: TriggerResponse[] }> {
  const buckets = new Map<TriggerPresentationType, TriggerResponse[]>();

  for (const trigger of triggers) {
    const type = trigger.type as TriggerPresentationType;
    const group = buckets.get(type) ?? [];
    group.push(trigger);
    buckets.set(type, group);
  }

  return TYPE_ORDER.filter((type) => buckets.has(type)).map((type) => ({
    type,
    triggers: buckets.get(type) ?? [],
  }));
}

export function requiredAgencyFieldHint(type: string): string {
  if (type === TriggerType.CRON) return 'Obrigatório para agência; agente ou conversa também são aceitos.';
  if (type === TriggerType.IDLE) return 'Agência que será executada após o tempo de inatividade.';
  if (type === TriggerType.AGENCY_TASK_COMPLETE) return 'Agência que será executada quando a agência monitorada completar uma task.';
  if (isEventTriggerType(type)) return 'Obrigatório agência ou agente.';
  return 'Obrigatório';
}
