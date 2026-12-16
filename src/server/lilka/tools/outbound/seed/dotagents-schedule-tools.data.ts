export type ScheduleToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  source: string;
};

export const SCHEDULE_SHARED = `export const DEFAULT_RESUME_PROMPT = 'Continue where you left off.';
export const MAX_DELAY_MINUTES = 525_600;

export function buildOneShotCronFromDelay(
  delayMinutes: number,
  timezone?: string,
): { cronExpression: string; scheduledAt: string; timezone: string } {
  if (!Number.isFinite(delayMinutes) || delayMinutes <= 0) throw new Error('delayMinutes must be a positive number');
  if (delayMinutes > MAX_DELAY_MINUTES) throw new Error('delayMinutes cannot exceed ' + MAX_DELAY_MINUTES + ' (one year)');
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
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '0';
  const fields = [get('second'), get('minute'), get('hour'), get('day'), get('month'), '*'];
  if (fields.some((field) => !/^[0-9*]+$/.test(field))) throw new Error('Could not build a valid cron expression for delayMinutes=' + delayMinutes);
  return { cronExpression: fields.join(' '), scheduledAt: scheduledAt.toISOString(), timezone: tz };
}

export type SleepTrigger = {
  id: string;
  name?: string;
  type: string;
  runOnce?: boolean;
  conversationId?: string | null;
  agentId?: string | null;
  cronExpression?: string | null;
  scheduledAt?: string | null;
  oneShotClaimedAt?: string | null;
  timezone?: string | null;
  resumePrompt?: string | null;
  isActive?: boolean;
};
`;

export const SCHEDULE_TOOL_SPECS: readonly ScheduleToolSpec[] = [
  {
    slug: 'schedule_sleep',
    description:
      'Pause the current conversation and schedule it to resume at a future time. Relative delays persist an absolute instant; cron schedules accept 5 or 6 fields. One-shot delivery consumes at most one attempt; a claimed attempt is not proof of completion. Requires an active conversation context.',
    parameters: {
      type: 'object',
      properties: {
        delayMinutes: {
          type: 'number',
          exclusiveMinimum: 0,
          maximum: 525_600,
          description: 'Positive minutes (fractions supported; maximum 525600) from now to resume the conversation. Mutually exclusive with cronExpression.',
        },
        cronExpression: {
          type: 'string',
          minLength: 1,
          description: 'Standard 5-field or 6-field (with seconds) cron expression for when to resume. Mutually exclusive with delayMinutes.',
        },
        resumePrompt: { type: 'string', description: 'Message injected when resuming. Defaults to continuing where the agent left off.' },
        timezone: { type: 'string', description: 'IANA timezone for cron scheduling (e.g. America/Sao_Paulo).' },
      },
      oneOf: [{ required: ['delayMinutes'] }, { required: ['cronExpression'] }],
    },
    source: `import { buildOneShotCronFromDelay, DEFAULT_RESUME_PROMPT } from './_schedule';

type Context = {
  projectId: string | null;
  conversationId?: string | null;
  agentId?: string | null;
  lilka: { triggers: { create(projectId: string, input: Record<string, unknown>): Promise<{ id: string }> } };
};

export default async function execute(input: Record<string, unknown>, context: Context) {
  if (!context.conversationId) {
    return {
      success: false,
      error: 'schedule_sleep requires an active conversation context',
      code: 'SCHEDULE_SLEEP_NO_CONVERSATION',
      cause: 'This tool can only be used during an active conversation stream.',
      nextStep: 'Use schedule_sleep from within a chat conversation, not from a standalone task.',
    };
  }
  if (!context.agentId) {
    return {
      success: false,
      error: 'schedule_sleep requires an agent context',
      code: 'SCHEDULE_SLEEP_NO_AGENT',
      cause: 'The current conversation stream does not include an agent id.',
      nextStep: 'Retry from an agent chat conversation.',
    };
  }
  const delay = typeof input.delayMinutes === 'number' ? input.delayMinutes : undefined;
  const cronInput = typeof input.cronExpression === 'string' ? input.cronExpression.trim() : '';
  const hasDelay = delay !== undefined && delay !== null;
  const hasCron = Boolean(cronInput);
  if (hasDelay === hasCron) {
    return {
      success: false,
      error: 'Provide exactly one of delayMinutes or cronExpression',
      code: 'SCHEDULE_SLEEP_INVALID_TIMING',
      nextStep: 'Set delayMinutes for a relative delay, or cronExpression for an absolute schedule.',
    };
  }
  let resolvedCron = cronInput;
  let scheduledAt: string | undefined;
  let resolvedTimezone = typeof input.timezone === 'string' && input.timezone.trim() ? input.timezone.trim() : undefined;
  if (hasDelay) {
    const built = buildOneShotCronFromDelay(delay as number, resolvedTimezone);
    resolvedCron = built.cronExpression;
    scheduledAt = built.scheduledAt;
    resolvedTimezone = built.timezone;
  }
  if (!context.projectId) throw new Error('Sleep operations require an active project');
  const conversationId = context.conversationId;
  const agentId = context.agentId;
  const prompt = typeof input.resumePrompt === 'string' && input.resumePrompt.trim() ? input.resumePrompt.trim() : DEFAULT_RESUME_PROMPT;
  const trigger = await context.lilka.triggers.create(context.projectId, {
    type: 'cron',
    name: 'Sleep: conversation ' + conversationId.slice(0, 8) + ' (' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6) + ')',
    cronExpression: resolvedCron,
    timezone: resolvedTimezone,
    agentId,
    conversationId,
    resumePrompt: prompt,
    runOnce: true,
    scheduledAt,
    isActive: true,
  });
  return {
    success: true,
    entity: 'trigger',
    action: 'scheduled',
    id: trigger.id,
    triggerId: trigger.id,
    conversationId,
    cronExpression: resolvedCron,
    scheduledAt,
    timezone: resolvedTimezone ?? null,
    resumePrompt: prompt,
    runOnce: true,
  };
}
`,
  },
  {
    slug: 'list_pending_sleeps',
    description:
      'List active one-shot conversation sleep triggers created by schedule_sleep. Returns trigger id, conversationId, cronExpression, resumePrompt, and scheduled metadata.',
    parameters: {
      type: 'object',
      properties: {
        conversationId: { type: 'string', description: 'Optional filter to sleeps for a specific conversation.' },
        activeOnly: { type: 'boolean', description: 'When true (default), only active triggers are returned.' },
      },
    },
    source: `import type { SleepTrigger } from './_schedule';

type Context = { projectId: string | null; lilka: { triggers: { list(projectId: string): Promise<SleepTrigger[]> } } };

export default async function execute(input: Record<string, unknown>, context: Context) {
  if (!context.projectId) throw new Error('Sleep operations require an active project');
  const conversationId = typeof input.conversationId === 'string' ? input.conversationId : undefined;
  const activeOnly = input.activeOnly !== false;
  const sleeps = (await context.lilka.triggers.list(context.projectId)).filter(
    (trigger) =>
      trigger.type === 'cron' &&
      trigger.runOnce &&
      trigger.conversationId &&
      (!conversationId || trigger.conversationId === conversationId) &&
      (!activeOnly || trigger.isActive),
  );
  return {
    success: true,
    entity: 'sleep_triggers',
    action: 'listed',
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
  };
}
`,
  },
  {
    slug: 'cancel_scheduled_sleep',
    description:
      'Cancel a pending conversation sleep created by schedule_sleep. Provide triggerId or conversationId. Deactivates the trigger without deleting history.',
    parameters: {
      type: 'object',
      properties: {
        triggerId: { type: 'string', description: 'Sleep trigger UUID from list_pending_sleeps or schedule_sleep.' },
        conversationId: { type: 'string', description: 'Cancel the active sleep for this conversation when triggerId is omitted.' },
      },
    },
    source: `import type { SleepTrigger } from './_schedule';

type Context = {
  projectId: string | null;
  lilka: {
    triggers: {
      list(projectId: string): Promise<SleepTrigger[]>;
      cancel(projectId: string, input: Record<string, unknown>): Promise<{ id: string }>;
    };
  };
};

export default async function execute(input: Record<string, unknown>, context: Context) {
  const triggerId = typeof input.triggerId === 'string' ? input.triggerId : undefined;
  const conversationId = typeof input.conversationId === 'string' ? input.conversationId : undefined;
  if (!triggerId && !conversationId) {
    return {
      success: false,
      error: 'Provide triggerId or conversationId',
      code: 'CANCEL_SLEEP_MISSING_TARGET',
      nextStep: 'Call list_pending_sleeps to find the trigger id, or pass conversationId.',
    };
  }
  if (!context.projectId) throw new Error('Sleep operations require an active project');
  let targetId = triggerId;
  if (!targetId && conversationId) {
    const match = (await context.lilka.triggers.list(context.projectId)).find(
      (trigger) => trigger.type === 'cron' && trigger.runOnce && trigger.conversationId === conversationId && trigger.isActive,
    );
    if (!match) return { success: false, error: 'No active sleep trigger found for conversation ' + conversationId, code: 'CANCEL_SLEEP_NOT_FOUND' };
    targetId = match.id;
  }
  await context.lilka.triggers.cancel(context.projectId, { id: targetId });
  return { success: true, entity: 'sleep_trigger', action: 'cancelled', id: targetId };
}
`,
  },
];
