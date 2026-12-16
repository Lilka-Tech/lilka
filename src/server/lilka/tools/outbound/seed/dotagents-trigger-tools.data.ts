import { z } from 'zod';
import { CreateTriggerSchema, MutationDeleteTriggerInput, UpdateTriggerSchema } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';

export type TriggerToolSpec = {
  slug: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Expression executed as `context.lilka.triggers.<call>`, with `id` bound to the active project. */
  call: string;
};

const TRIGGER_TYPES = ['file-watch', 'cron', 'idle', 'agency-task-complete', 'recording-complete', 'agent-response-complete'];

/** Strip server-owned project identity from every branch of the native input schema. */
function publicSchema(schema: z.ZodType): Record<string, unknown> {
  const value = z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' }) as Record<string, unknown>;
  const strip = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const record = node as Record<string, any>;
    if (record.properties) delete record.properties.projectId;
    if (Array.isArray(record.required)) record.required = record.required.filter((key: string) => key !== 'projectId');
    if (record.properties?.type?.enum) record.properties.type.enum = record.properties.type.enum.filter((item: string) => TRIGGER_TYPES.includes(item));
    for (const item of Object.values(record)) {
      if (Array.isArray(item)) item.forEach(strip);
      else strip(item);
    }
  };
  strip(value);
  value.type = 'object';
  return value;
}

export const TRIGGER_TOOL_SPECS: readonly TriggerToolSpec[] = [
  {
    slug: 'list_triggers',
    description:
      'List active project triggers and all configuration fields, including file-watch, cron, idle, agency-task-complete, recording-complete and agent-response-complete. Project identity comes from the runtime.',
    parameters: { type: 'object', properties: {} },
    call: 'list(id)',
  },
  {
    slug: 'create_trigger',
    description:
      'Create an active project trigger using the native type-specific contract: file-watch requires folderPath and agencyId (line ID); cron requires cronExpression and an agent or line target; idle requires idleDuration and agencyId (line ID); agency-task-complete requires sourceAgencyId and agencyId (line IDs); recording-complete and agent-response-complete require an agent or line target. Duration uses 30m/2h/1d; filePattern is a regular expression. Cron supports timezone, runOnce, conversationId and resumePrompt. Defaults to file-watch. Persisting a trigger does not prove execution.',
    parameters: publicSchema(CreateTriggerSchema),
    call: 'create(id, input)',
  },
  {
    slug: 'update_trigger',
    description:
      'Update an active project trigger using native validation and scope guards. Supports all six UI types and their fields: watch flags/regex, cron/timezone/conversation/resume/runOnce, idleDuration and sourceAgencyId. Nullable fields can be cleared. Inspect the current configuration before changing type.',
    parameters: publicSchema(UpdateTriggerSchema),
    call: 'update(id, input)',
  },
  {
    slug: 'delete_trigger',
    description: 'Delete a trigger in the active project and stop its monitoring or scheduled execution.',
    parameters: publicSchema(MutationDeleteTriggerInput),
    call: 'delete(id, input)',
  },
  {
    slug: 'cancel_trigger',
    description: 'Deactivate an active project trigger without deleting its record.',
    parameters: publicSchema(MutationDeleteTriggerInput),
    call: 'cancel(id, input)',
  },
];
