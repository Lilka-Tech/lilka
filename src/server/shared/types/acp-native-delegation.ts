import type { JSONSchema7 } from 'json-schema';
/** ACP uses persisted target engines. Native-model spawn schemas remain unchanged. */
export function acpNativeDelegationSchemas(targetIds: string[]): {
  spawn: JSONSchema7;
  team: JSONSchema7;
  advisor: JSONSchema7;
} {
  const invocation: JSONSchema7 = {
    type: 'string',
    format: 'uuid',
    description: 'Stable invocation UUID; reuse only for the same operation. Unknown outcomes require reconciliation, never an automatic retry under a new ID.',
  };
  const job: JSONSchema7 = {
    type: 'object',
    properties: {
      targetAgentId: { type: 'string', enum: targetIds },
      prompt: { type: 'string', minLength: 1, maxLength: 12000 },
      name: { type: 'string', minLength: 1, maxLength: 120 },
    },
    required: ['targetAgentId', 'prompt'],
    additionalProperties: false,
  };
  return {
    spawn: {
      ...job,
      properties: { ...job.properties, invocationId: invocation, retryFailed: { type: 'boolean' } },
      required: [...job.required!, 'invocationId'],
    },
    team: {
      type: 'object',
      properties: {
        invocationId: invocation,
        retryFailed: { type: 'boolean' },
        leaderTargetAgentId: { type: 'string', enum: targetIds },
        leaderName: { type: 'string', minLength: 1, maxLength: 120 },
        objective: { type: 'string', minLength: 1, maxLength: 12000 },
        tasks: { type: 'array', minItems: 1, maxItems: 3, items: job },
      },
      required: ['invocationId', 'leaderTargetAgentId', 'tasks'],
      additionalProperties: false,
    },
    advisor: {
      type: 'object',
      properties: {
        invocationId: invocation,
        question: { type: 'string', minLength: 1, maxLength: 12000 },
      },
      required: ['invocationId', 'question'],
      additionalProperties: false,
    },
  };
}

export function hasPersistedNativeDelegationEngine(agent: {
  executionSequence?: Array<{ type: string }> | null;
  resolvedExecutionSequence?: Array<{ type: string }>;
}): boolean {
  return (agent.resolvedExecutionSequence?.[0]?.type ?? agent.executionSequence?.[0]?.type) === 'model';
}
