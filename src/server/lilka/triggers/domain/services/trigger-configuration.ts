import { BadRequestException } from '@nestjs/common';
import * as cron from 'node-cron';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { TriggerEntity } from '../entities/trigger.entity';
import { compileWatchFilePattern } from '../filesystem-watcher/policies/watch-file-pattern.policy';

const AGENCY_REQUIRED_TRIGGER_TYPES = new Set<TriggerType>([TriggerType.FILE_WATCH, TriggerType.IDLE, TriggerType.AGENCY_TASK_COMPLETE]);
const VALID_EVAL_ACTIONS = new Set(['run_suite', 'run_regression_suites', 'consolidate_signals']);

/** Validate the resulting entity, never a patch in isolation. */
export function assertTriggerConfiguration(trigger: Partial<TriggerEntity>): void {
  const isEvalTarget = trigger.targetKind === 'eval';
  if (isEvalTarget) {
    if (!trigger.evalAction || !VALID_EVAL_ACTIONS.has(trigger.evalAction)) {
      throw new BadRequestException('An eval trigger requires a valid evalAction (run_suite, run_regression_suites, consolidate_signals)');
    }
  } else {
    if (!trigger.agencyId && !trigger.agentId && !(trigger.type === TriggerType.CRON && trigger.conversationId))
      throw new BadRequestException('A trigger requires an agent or agency target');
    if (trigger.type && AGENCY_REQUIRED_TRIGGER_TYPES.has(trigger.type) && !trigger.agencyId) {
      throw new BadRequestException(`Trigger type "${trigger.type}" requires an agencyId (line) target`);
    }
  }
  if (trigger.type === TriggerType.CRON) {
    if (!trigger.cronExpression || !cron.validate(trigger.cronExpression)) throw new BadRequestException('Invalid cronExpression');
    if (trigger.timezone) {
      try {
        new Intl.DateTimeFormat('en', { timeZone: trigger.timezone }).format();
      } catch {
        throw new BadRequestException('Invalid IANA timezone');
      }
    }
    if (trigger.scheduledAt && (!trigger.runOnce || !Number.isFinite(Date.parse(trigger.scheduledAt)))) {
      throw new BadRequestException('scheduledAt requires a valid one-shot instant');
    }
  }
  if (trigger.type === TriggerType.FILE_WATCH && !trigger.folderPath?.trim()) throw new BadRequestException('folderPath is required');
  if (trigger.filePattern) {
    try {
      compileWatchFilePattern(trigger.filePattern);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Invalid filePattern');
    }
  }
  if (trigger.type === TriggerType.IDLE && (!trigger.idleDuration || !/^[1-9]\d*[mhd]$/.test(trigger.idleDuration))) {
    throw new BadRequestException('idleDuration must be positive, for example 30m');
  }
  if (!isEvalTarget && trigger.type === TriggerType.AGENCY_TASK_COMPLETE && !trigger.sourceAgencyId)
    throw new BadRequestException('sourceAgencyId is required');
}

/** A type transition cannot retain configuration belonging to its previous runtime. */
export function clearedTriggerFields(type: TriggerType) {
  return {
    ...(type !== TriggerType.CRON ? { cronExpression: null, timezone: null, conversationId: null, resumePrompt: null, scheduledAt: null, runOnce: false } : {}),
    ...(type !== TriggerType.FILE_WATCH ? { folderPath: null, filePattern: null } : {}),
    ...(type !== TriggerType.IDLE ? { idleDuration: null } : {}),
    ...(type !== TriggerType.AGENCY_TASK_COMPLETE ? { sourceAgencyId: null } : {}),
  };
}
