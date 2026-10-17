import { BadRequestException } from '@nestjs/common';
import * as cron from 'node-cron';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import type { TriggerEntity } from '../entities/trigger.entity';

/** Validate the resulting entity, never a patch in isolation. */
export function assertTriggerConfiguration(trigger: Partial<TriggerEntity>): void {
  if (!trigger.agencyId && !trigger.agentId && !(trigger.type === TriggerType.CRON && trigger.conversationId))
    throw new BadRequestException('A trigger requires an agent or agency target');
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
      new RegExp(trigger.filePattern);
    } catch {
      throw new BadRequestException('Invalid filePattern');
    }
  }
  if (trigger.type === TriggerType.IDLE && (!trigger.idleDuration || !/^[1-9]\d*[mhd]$/.test(trigger.idleDuration))) {
    throw new BadRequestException('idleDuration must be positive, for example 30m');
  }
  if (trigger.type === TriggerType.AGENCY_TASK_COMPLETE && !trigger.sourceAgencyId) throw new BadRequestException('sourceAgencyId is required');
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
