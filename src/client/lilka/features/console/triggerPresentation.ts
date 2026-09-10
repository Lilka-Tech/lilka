import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { t as uiText } from '@/client/lilka/i18n';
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
      return uiText('components.inactivity.924603');
    case TriggerType.AGENCY_TASK_COMPLETE:
      return uiText('console.agency.task.de5a61');
    case TriggerType.RECORDING_COMPLETE:
      return uiText('console.recording.finished.2968d0');
    case TriggerType.AGENT_RESPONSE_COMPLETE:
      return uiText('console.agent.response.13f446');
    case TriggerType.CONVERSATION_END:
      return uiText('console.conversation.end.be8c0a');
    case TriggerType.TASK_COMPLETE:
      return uiText('console.task.completed.deea87');
    case TriggerType.ERROR_DETECTED:
      return uiText('console.error.detected.5be040');
    default:
      return uiText('console.file.folder.b7a2a7');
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
      issues.push({ severity: 'error', message: uiText('console.file.or.folder.path.is.not.set.6e3f7f') });
    }
    if (!trigger.agencyId) {
      issues.push({ severity: 'error', message: uiText('console.no.linked.agency.f4d994') });
    } else if (!lookup.agencyNameById.has(trigger.agencyId)) {
      issues.push({ severity: 'error', message: uiText('console.linked.agency.not.found.83d0e2') });
    }
    return issues;
  }

  if (trigger.type === TriggerType.CRON) {
    if (!trigger.cronExpression?.trim()) {
      issues.push({ severity: 'error', message: uiText('console.cron.expression.is.not.set.8da418') });
    }

    const hasConversation = Boolean(trigger.conversationId);
    const hasAgency = Boolean(trigger.agencyId);
    const hasAgent = Boolean(trigger.agentId);

    if (!hasConversation && !hasAgency && !hasAgent) {
      issues.push({ severity: 'error', message: uiText('console.no.linked.target.agency.agent.or.conversation.aa7a3d') });
    }

    if (hasAgency && trigger.agencyId && !lookup.agencyNameById.has(trigger.agencyId)) {
      issues.push({ severity: 'error', message: uiText('console.linked.agency.not.found.83d0e2') });
    }

    if (hasAgent && trigger.agentId && !lookup.agentNameById.has(trigger.agentId)) {
      issues.push({ severity: 'error', message: uiText('console.linked.agent.not.found.084239') });
    }

    if (hasConversation && !hasAgent) {
      issues.push({ severity: 'warning', message: uiText('console.linked.conversation.has.no.explicit.agent.the.agent.will.2ec950') });
    }

    return issues;
  }

  if (trigger.type === TriggerType.IDLE) {
    if (!trigger.idleDuration?.trim()) {
      issues.push({ severity: 'error', message: uiText('console.inactivity.period.is.not.set.14c7bc') });
    } else if (!/^\d+[mhd]$/.test(trigger.idleDuration)) {
      issues.push({ severity: 'error', message: uiText('console.invalid.duration.format.use.30m.2h.or.1d.c8aaeb') });
    }
    if (!trigger.agencyId) {
      issues.push({ severity: 'error', message: uiText('console.no.linked.agency.f4d994') });
    } else if (!lookup.agencyNameById.has(trigger.agencyId)) {
      issues.push({ severity: 'error', message: uiText('console.linked.agency.not.found.83d0e2') });
    }
    return issues;
  }

  if (trigger.type === TriggerType.AGENCY_TASK_COMPLETE) {
    if (!trigger.sourceAgencyId) {
      issues.push({ severity: 'error', message: uiText('console.no.monitored.agency.set.95bddf') });
    } else if (!lookup.agencyNameById.has(trigger.sourceAgencyId)) {
      issues.push({ severity: 'error', message: uiText('console.monitored.agency.not.found.34f3b5') });
    }
    if (!trigger.agencyId) {
      issues.push({ severity: 'error', message: uiText('console.no.agency.to.run.is.set.09bf2a') });
    } else if (!lookup.agencyNameById.has(trigger.agencyId)) {
      issues.push({ severity: 'error', message: uiText('console.agency.to.run.was.not.found.4448ca') });
    }
    return issues;
  }

  const hasAgency = Boolean(trigger.agencyId);
  const hasAgent = Boolean(trigger.agentId);

  if (!hasAgency && !hasAgent) {
    issues.push({ severity: 'error', message: uiText('console.no.linked.target.agency.or.agent.ed0518') });
  }

  if (hasAgency && trigger.agencyId && !lookup.agencyNameById.has(trigger.agencyId)) {
    issues.push({ severity: 'error', message: uiText('console.linked.agency.not.found.83d0e2') });
  }

  if (hasAgent && trigger.agentId && !lookup.agentNameById.has(trigger.agentId)) {
    issues.push({ severity: 'error', message: uiText('console.linked.agent.not.found.084239') });
  }

  return issues;
}

export function isTriggerIncomplete(trigger: TriggerResponse, lookup: TriggerTargetLookup): boolean {
  return getTriggerIssues(trigger, lookup).some((issue) => issue.severity === 'error');
}

export function getTriggerExecutionBlockers(trigger: TriggerResponse, lookup: TriggerTargetLookup): string[] {
  const blockers: string[] = [];

  if (!trigger.isActive) {
    blockers.push(uiText('components.trigger.paused.manually.488f88'));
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
    return uiText('console.manually.paused.new.runs.are.disabled.until.you.reactivate.34f575');
  }

  const blockers = getTriggerExecutionBlockers(trigger, lookup).filter((blocker) => blocker !== uiText('components.trigger.paused.manually.488f88'));
  if (blockers.length === 0) return null;

  return uiText('console.active.but.will.not.fire.20e5f3', { value0: blockers.join(' ') });
}

export function getTriggerExecutionStatus(trigger: TriggerResponse, lookup: TriggerTargetLookup): string {
  if (!trigger.isActive) {
    return uiText('console.will.not.run.while.paused.d81888');
  }

  const blockers = getTriggerExecutionBlockers(trigger, lookup);
  if (blockers.length > 0) {
    return uiText('console.will.not.run.921c3a', { value0: blockers.join(' ') });
  }

  return uiText('console.ready.to.run.when.the.condition.is.met.96401e');
}

export function triggerTargetLabel(trigger: TriggerResponse, lookup: TriggerTargetLookup): string {
  if (trigger.conversationId) {
    const agentName = trigger.agentId ? lookup.agentNameById.get(trigger.agentId) : null;
    if (agentName) return uiText('console.conversation.4bddf9', { value0: agentName });
    return uiText('console.linked.conversation.cdf385');
  }

  if (trigger.agentId) {
    return lookup.agentNameById.get(trigger.agentId) ?? uiText('console.agent.not.found.3f5bdb');
  }

  if (trigger.agencyId) {
    return lookup.agencyNameById.get(trigger.agencyId) ?? uiText('console.agency.not.found.e924a6');
  }

  return uiText('console.not.linked.300ece');
}

export function triggerDescription(
  trigger: Pick<TriggerResponse, 'type' | 'cronExpression' | 'folderPath' | 'watchForAdditions' | 'watchForModifications'>,
): string {
  if (trigger.type === TriggerType.IDLE)
    return uiText('console.no.messages.for.6074d7', { value0: (trigger as TriggerResponse).idleDuration ?? uiText('console.duration.not.set.f70b53') });
  if (trigger.type === TriggerType.AGENCY_TASK_COMPLETE) return uiText('console.when.the.monitored.agency.s.task.finishes.85db1f');
  if (trigger.type === TriggerType.RECORDING_COMPLETE) return uiText('console.when.a.recording.is.finished.and.saved.65dbec');
  if (trigger.type === TriggerType.AGENT_RESPONSE_COMPLETE) return uiText('console.immediately.after.the.agent.finishes.responding.a1c68e');
  if (trigger.type === TriggerType.CONVERSATION_END) return uiText('console.when.a.conversation.ends.19c593');
  if (trigger.type === TriggerType.TASK_COMPLETE) return uiText('console.when.a.task.completes.6950b0');
  if (trigger.type === TriggerType.ERROR_DETECTED) return uiText('console.when.an.error.is.detected.e0213c');
  if (trigger.type === TriggerType.CRON) return trigger.cronExpression?.trim() || uiText('console.cron.is.not.set.d1d5c3');
  if (trigger.watchForAdditions && trigger.watchForModifications) {
    return uiText('console.added.or.edited.in.83bb37', { value0: trigger.folderPath?.trim() || uiText('console.folder.not.set.959fa6') });
  }
  return uiText('console.edited.in.9c6e9c', { value0: trigger.folderPath?.trim() || uiText('console.file.folder.not.set.429f95') });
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
  if (type === TriggerType.CRON) return uiText('console.required.for.an.agency.an.agent.or.conversation.is.268bc6');
  if (type === TriggerType.IDLE) return uiText('console.agency.to.run.after.the.inactivity.period.c1a2c6');
  if (type === TriggerType.AGENCY_TASK_COMPLETE) return uiText('console.agency.to.run.when.the.monitored.agency.completes.a.c21416');
  if (isEventTriggerType(type)) return uiText('console.an.agency.or.agent.is.required.5884b2');
  return uiText('console.required.5463a0');
}
