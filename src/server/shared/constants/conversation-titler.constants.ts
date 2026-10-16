import type { UUID } from '@/server/shared/types/uuid';

export const CONVERSATION_TITLER_AGENT_ID = '7c8d9e0f-1a2b-4c3d-8e7f-090a1b2c3d4e' as UUID;

export const CONVERSATION_TITLE_HOOK_PROMPT =
  'Generate a concise conversation title. The conversation id is {{conversation.id}}. Read that persisted conversation, then update its title exactly once when there is a meaningful user goal.';
