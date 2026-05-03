export abstract class ConversationProjectContract {
  abstract updateProjectId(conversationId: string, projectId: string | null): Promise<void>;
  abstract findConversationById(conversationId: string): Promise<{ id: string; projectId?: string | null } | null>;
  abstract clearProjectIdByProject(projectId: string): Promise<void>;
  abstract findConversationIdsByProjectId(projectId: string): Promise<string[]>;
}
