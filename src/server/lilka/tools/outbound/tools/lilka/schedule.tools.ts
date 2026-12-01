import { Injectable } from '@nestjs/common';
import { WORKSPACE_TOOL_GROUP } from '@server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter as ToolRegistry } from '@server/lilka/tools/outbound/adapters/tool-registry.adapter';
import * as cron from 'node-cron';
import { ChangeTriggerStatusUseCase } from '@/server/lilka/triggers/domain/use-cases/change-trigger-status.use-case';
import { CreateTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/create-trigger.use-case';
import { QueryTriggersUseCase } from '@/server/lilka/triggers/domain/use-cases/query-triggers.use-case';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { registerTools } from '../register-tool';
import { WorkspaceToolResultHelper } from '../tool-result';

export const SCHEDULE_WORKSPACE_TOOL_NAMES = ['schedule_sleep', 'list_pending_sleeps', 'cancel_scheduled_sleep'] as const;

const DEFAULT_RESUME_PROMPT = 'Continue where you left off.';
const MAX_DELAY_MINUTES = 525_600;

export function buildOneShotCronFromDelay(delayMinutes: number, timezone?: string): { cronExpression: string; scheduledAt: string; timezone: string } {
  if (!Number.isFinite(delayMinutes) || delayMinutes <= 0) {
    throw new Error('delayMinutes must be a positive number');
  }
  if (delayMinutes > MAX_DELAY_MINUTES) {
    throw new Error(`delayMinutes cannot exceed ${MAX_DELAY_MINUTES} (one year)`);
  }

  const scheduledAt = new Date(Date.now() + Math.max(1, Math.ceil(delayMinutes * 60_000)));
  const tz = timezone?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    second: 'numeric',
    minute: 'numeric',
    hour: 'numeric',
    day: 'numeric',
    month: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(scheduledAt);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '0';
  const cronExpression = `${get('second')} ${get('minute')} ${get('hour')} ${get('day')} ${get('month')} *`;

  if (!cron.validate(cronExpression)) {
    throw new Error(`Could not build a valid cron expression for delayMinutes=${delayMinutes}`);
  }

  return { cronExpression, scheduledAt: scheduledAt.toISOString(), timezone: tz };
}

@Injectable()
export class ScheduleTools {
  constructor(
    private readonly toolRegistry: ToolRegistry,
    private readonly createTriggerUseCase: CreateTriggerUseCase,
    private readonly queryTriggersUseCase: QueryTriggersUseCase,
    private readonly changeTriggerStatusUseCase: ChangeTriggerStatusUseCase,
  ) {}

  registerAll(): void {
    registerTools(this.toolRegistry, [
      {
        name: 'schedule_sleep',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Pause the current conversation and schedule it to resume at a future time. ' +
          'Relative delays persist an absolute instant; cron schedules accept 5 or 6 fields. One-shot delivery consumes at most one attempt; a claimed attempt is not proof of completion. ' +
          'Requires an active conversation context (conversationId is injected automatically).',
        parametersSchema: {
          type: 'object',
          properties: {
            delayMinutes: {
              type: 'number',
              exclusiveMinimum: 0,
              maximum: MAX_DELAY_MINUTES,
              description:
                'Positive minutes (fractions supported; maximum 525600) from now to resume the conversation. Mutually exclusive with cronExpression.',
            },
            cronExpression: {
              type: 'string',
              minLength: 1,
              description: 'Standard 5-field or 6-field (with seconds) cron expression for when to resume. Mutually exclusive with delayMinutes.',
            },
            resumePrompt: {
              type: 'string',
              description: 'Message injected when resuming. Defaults to continuing where the agent left off.',
            },
            timezone: {
              type: 'string',
              description: 'IANA timezone for cron scheduling (e.g. America/Sao_Paulo). Used with delayMinutes or cronExpression.',
            },
          },
          oneOf: [{ required: ['delayMinutes'] }, { required: ['cronExpression'] }],
        },
        execute: async ({
          delayMinutes,
          cronExpression,
          resumePrompt,
          timezone,
          __activeProjectId: projectId,
          __activeConversationId: conversationId,
          __activeAgentId: agentId,
        }: {
          delayMinutes?: number;
          cronExpression?: string;
          resumePrompt?: string;
          timezone?: string;
          __activeConversationId?: string;
          __activeAgentId?: string;
          __activeProjectId: string;
        }) => {
          if (!conversationId) {
            return WorkspaceToolResultHelper.fail({
              error: 'schedule_sleep requires an active conversation context',
              code: 'SCHEDULE_SLEEP_NO_CONVERSATION',
              cause: 'This tool can only be used during an active conversation stream.',
              nextStep: 'Use schedule_sleep from within a chat conversation, not from a standalone task.',
            });
          }
          if (!agentId) {
            return WorkspaceToolResultHelper.fail({
              error: 'schedule_sleep requires an agent context',
              code: 'SCHEDULE_SLEEP_NO_AGENT',
              cause: 'The current conversation stream does not include an agent id.',
              nextStep: 'Retry from an agent chat conversation.',
            });
          }

          const hasDelay = delayMinutes !== undefined && delayMinutes !== null;
          const hasCron = Boolean(cronExpression?.trim());
          if (hasDelay === hasCron) {
            return WorkspaceToolResultHelper.fail({
              error: 'Provide exactly one of delayMinutes or cronExpression',
              code: 'SCHEDULE_SLEEP_INVALID_TIMING',
              nextStep: 'Set delayMinutes for a relative delay, or cronExpression for an absolute schedule.',
            });
          }

          let resolvedCron = cronExpression?.trim() ?? '';
          let scheduledAt: string | undefined;
          let resolvedTimezone = timezone?.trim() || undefined;

          if (hasDelay) {
            const built = buildOneShotCronFromDelay(delayMinutes as number, resolvedTimezone);
            resolvedCron = built.cronExpression;
            scheduledAt = built.scheduledAt;
            resolvedTimezone = built.timezone;
          } else if (!cron.validate(resolvedCron)) {
            return WorkspaceToolResultHelper.fail({
              error: `Invalid cron expression: ${resolvedCron}`,
              code: 'SCHEDULE_SLEEP_INVALID_CRON',
              nextStep: 'Use a valid 5-field or 6-field cron expression, or delayMinutes instead.',
            });
          }

          if (!projectId) throw new Error('Sleep operations require an active project');
          const prompt = resumePrompt?.trim() || DEFAULT_RESUME_PROMPT;
          const trigger = await this.createTriggerUseCase.execute({
            projectId,
            type: TriggerType.CRON,
            name: `Sleep: conversation ${conversationId.slice(0, 8)}`,
            cronExpression: resolvedCron,
            timezone: resolvedTimezone,
            agentId,
            conversationId,
            resumePrompt: prompt,
            runOnce: true,
            scheduledAt,
            isActive: true,
          });

          return WorkspaceToolResultHelper.build('trigger', 'scheduled', {
            id: trigger.id,
            extra: {
              triggerId: trigger.id,
              conversationId,
              cronExpression: resolvedCron,
              scheduledAt,
              timezone: resolvedTimezone ?? null,
              resumePrompt: prompt,
              runOnce: true,
            },
          });
        },
      },
      {
        name: 'list_pending_sleeps',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'List active one-shot conversation sleep triggers created by schedule_sleep. ' +
          'Returns trigger id, conversationId, cronExpression, resumePrompt, and scheduled metadata.',
        parametersSchema: {
          type: 'object',
          properties: {
            conversationId: { type: 'string', description: 'Optional filter to sleeps for a specific conversation.' },
            activeOnly: { type: 'boolean', description: 'When true (default), only active triggers are returned.' },
          },
        },
        execute: async ({
          conversationId,
          activeOnly = true,
          __activeProjectId: projectId,
        }: {
          conversationId?: string;
          activeOnly?: boolean;
          __activeProjectId: string;
        }) => {
          if (!projectId) throw new Error('Sleep operations require an active project');
          const triggers = await this.queryTriggersUseCase.execute(projectId);
          const sleeps = triggers.filter(
            (trigger) =>
              trigger.type === TriggerType.CRON &&
              trigger.runOnce &&
              trigger.conversationId &&
              (!conversationId || trigger.conversationId === conversationId) &&
              (!activeOnly || trigger.isActive),
          );
          return WorkspaceToolResultHelper.build('sleep_triggers', 'listed', {
            extra: {
              count: sleeps.length,
              sleeps: sleeps.map((trigger) => ({
                id: trigger.id,
                name: trigger.name,
                conversationId: trigger.conversationId,
                agentId: trigger.agentId,
                cronExpression: trigger.cronExpression,
                scheduledAt: trigger.scheduledAt,
                oneShotClaimedAt: trigger.oneShotClaimedAt ?? null,
                deliveryPolicy: 'at-most-once attempt; claimed does not mean completed',
                timezone: trigger.timezone,
                resumePrompt: trigger.resumePrompt,
                isActive: trigger.isActive,
              })),
            },
          });
        },
      },
      {
        name: 'cancel_scheduled_sleep',
        group: WORKSPACE_TOOL_GROUP,
        description:
          'Cancel a pending conversation sleep created by schedule_sleep. ' +
          'Provide triggerId or conversationId. Deactivates the trigger without deleting history.',
        parametersSchema: {
          type: 'object',
          properties: {
            triggerId: { type: 'string', description: 'Sleep trigger UUID from list_pending_sleeps or schedule_sleep.' },
            conversationId: { type: 'string', description: 'Cancel the active sleep for this conversation when triggerId is omitted.' },
          },
        },
        execute: async ({
          triggerId,
          conversationId,
          __activeProjectId: projectId,
        }: {
          triggerId?: string;
          conversationId?: string;
          __activeProjectId: string;
        }) => {
          if (!triggerId && !conversationId) {
            return WorkspaceToolResultHelper.fail({
              error: 'Provide triggerId or conversationId',
              code: 'CANCEL_SLEEP_MISSING_TARGET',
              nextStep: 'Call list_pending_sleeps to find the trigger id, or pass conversationId.',
            });
          }

          if (!projectId) throw new Error('Sleep operations require an active project');
          let targetId = triggerId;
          if (!targetId && conversationId) {
            if (!projectId) throw new Error('Sleep operations require an active project');
            const triggers = await this.queryTriggersUseCase.execute(projectId);
            const match = triggers.find(
              (trigger) => trigger.type === TriggerType.CRON && trigger.runOnce && trigger.conversationId === conversationId && trigger.isActive,
            );
            if (!match) {
              return WorkspaceToolResultHelper.fail({
                error: `No active sleep trigger found for conversation ${conversationId}`,
                code: 'CANCEL_SLEEP_NOT_FOUND',
              });
            }
            targetId = match.id;
          }

          await this.changeTriggerStatusUseCase.execute(projectId, targetId as string, false);
          return WorkspaceToolResultHelper.build('sleep_trigger', 'cancelled', { id: targetId });
        },
      },
    ]);
  }
}
