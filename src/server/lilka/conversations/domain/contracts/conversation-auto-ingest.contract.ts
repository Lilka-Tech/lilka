/**
 * Post-chat hook: after a conversation finishes memory extraction, opportunistically ingest it into
 * the project's default Knowledge Lab when the project opted into automatic conversation ingestion.
 * Bound by the knowledge-labs module; optional so isolated tests can construct the conversation use
 * cases without the knowledge graph. Implementations must be idempotent and non-fatal.
 */
export abstract class ConversationAutoIngestContract {
  abstract autoIngestConversationIfEnabled(projectId: string, conversationId: string): Promise<void>;
}
