
export const WORKSPACE_TOOL_NAMES = [
] as const;

/** Conversation tools that require a project-scoped execution context. */
export const CONVERSATION_WORKSPACE_TOOL_NAMES = [
  'list_recent_conversations',
  'search_conversations',
  'read_conversation_messages',
  'send_message_to_conversation',
  'rename_current_conversation',
  'update_conversation_title',
] as const;
