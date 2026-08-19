import type { ToolDefinition } from '../../domain/types/tool.types';

export const AGENCY_RUNTIME_CAPABILITIES: ToolDefinition[] = [
  {
    name: 'send_task',
    description: 'Routes unfinished work to an allowed nonterminal agency step.',
    group: 'agency-runtime',
    parametersSchema: {
      type: 'object',
      properties: {
        instruction: { type: 'string', description: 'The specific task, instruction or feedback to be processed by the recipient.' },
        targetStepId: { type: 'string', description: 'A nonterminal destination stepId.' },
      },
      required: ['instruction', 'targetStepId'],
    },
  },
  {
    name: 'post_task_comment',
    description: 'Appends a durable collaboration note to the current agency task.',
    group: 'agency-runtime',
    parametersSchema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['handoff', 'finding', 'decision', 'risk', 'question', 'validation', 'summary'] },
        body: { type: 'string', description: 'A concise durable note, at most 8000 characters.' },
        evidence: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['message', 'trace_event', 'tool_event', 'file', 'revision', 'comment'] },
              ref: { type: 'string' },
              label: { type: 'string' },
            },
            required: ['kind', 'ref'],
          },
        },
      },
      required: ['type', 'body'],
    },
  },
  {
    name: 'list_task_comments',
    description: 'Reads durable collaboration notes from the current agency task.',
    group: 'agency-runtime',
    parametersSchema: {
      type: 'object',
      properties: {
        types: { type: 'array', maxItems: 7, items: { type: 'string', enum: ['handoff', 'finding', 'decision', 'risk', 'question', 'validation', 'summary'] } },
        stepId: { type: 'string' },
        attempt: { type: 'integer', minimum: 1 },
        cursor: { type: 'string', description: 'Opaque cursor returned by the previous page.' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
    },
  },
  {
    name: 'finish_task_with_status',
    description: 'Finishes a task from a terminal-capable agency step.',
    group: 'agency-runtime',
    parametersSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['completed', 'failed', 'cancelled'] },
        summary: { type: 'string' },
        validation: { type: 'string' },
        revisionId: { type: 'string' },
        failureCode: { type: 'string' },
        failureMessage: { type: 'string' },
        evidence: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['message', 'trace_event', 'tool_event', 'file', 'revision', 'comment'] },
              ref: { type: 'string' },
              label: { type: 'string' },
            },
            required: ['kind', 'ref'],
          },
        },
      },
      required: ['status', 'summary'],
    },
  },
  {
    name: 'list_executions',
    description: 'Lists execution history for the current agency task.',
    group: 'agency-runtime',
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    name: 'read_execution',
    description: 'Reads one execution from the current agency task history.',
    group: 'agency-runtime',
    parametersSchema: { type: 'object', properties: { stepId: { type: 'string' }, index: { type: 'number' } } },
  },
];

export const SUBAGENCY_RUNTIME_CAPABILITY: ToolDefinition = {
  name: 'complete_subagency',
  description: 'Completes the current sub-agency scope and returns its result to the parent agency.',
  group: 'agency-runtime',
  parametersSchema: { type: 'object', properties: { output: { type: 'string' }, targetStepId: { type: 'string', nullable: true } }, required: ['output'] },
};

export const AGENCY_RUNTIME_CAPABILITY_BY_NAME = new Map(
  [...AGENCY_RUNTIME_CAPABILITIES, SUBAGENCY_RUNTIME_CAPABILITY].map((definition) => [definition.name, definition] as const),
);

export function getAgencyRuntimeCapability(name: string): ToolDefinition {
  const definition = AGENCY_RUNTIME_CAPABILITY_BY_NAME.get(name);
  if (!definition) throw new Error(`Unknown agency runtime capability: ${name}`);
  return definition;
}
