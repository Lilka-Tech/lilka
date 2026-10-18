import type { HookCondition } from '@/server/shared/hooks';

const CONVERSATION: HookCondition = { op: 'eq', path: 'trigger.kind', value: 'conversation' };

/** Skip memory pipelines until the user has sent at least one message in the session. */
export const LILKAGENT_MEMORY_EXTRACTION_CONDITION: HookCondition = {
  op: 'all',
  conditions: [CONVERSATION, { op: 'gte', path: 'conversation.userMessageCount', value: 1 }],
};

/** A single explicit procedure can provide sufficient evidence; model assesses usefulness. */
export const LILKAGENT_PROJECT_IMPROVEMENT_CONDITION: HookCondition = {
  op: 'all',
  conditions: [CONVERSATION, { op: 'gte', path: 'conversation.userMessageCount', value: 1 }],
};

/** Preference-focused review on calm sessions (tool failures handled by the tool_calling_error hook). */
export const LILKAGENT_USER_IMPROVEMENT_CONDITION: HookCondition = {
  op: 'all',
  conditions: [CONVERSATION, { op: 'gte', path: 'conversation.userMessageCount', value: 3 }, { op: 'eq', path: 'conversation.toolErrorCount', value: 0 }],
};

export const LILKAGENT_TOOL_FAILURE_CONDITION: HookCondition = {
  op: 'all',
  conditions: [CONVERSATION, { op: 'eq', path: 'tool.status', value: 'error' }],
};

export const LEGACY_LILKAGENT_HOOK_SOURCE_KINDS = [
  'lilkagent-memory-extraction-project-default',
  'lilkagent-memory-extraction-user-default',
  'lilkagent-conversation-improvement-default',
  'lilkagent-conversation-title-default',
] as const;
