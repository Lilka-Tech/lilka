/**
 * Narrow shape of an agent consumed by `StreamAssistantReplyUseCase`.
 * Intentionally decouples conversations/ from the `AgentEntity` ORM type
 * owned by the agents/ module. Only the fields the streaming path needs.
 */
export interface AgentModelRef {
  name: string;
  provider?: {
    name?: string;
    apiKey?: string;
    baseUrl?: string;
  };
}

export interface AgentDetails {
  id: string;
  systemPrompt?: string | null;
  model?: AgentModelRef | null;
  temperature?: number | null;
  maxTokens?: number | null;
  topP?: number | null;
  presencePenalty?: number | null;
  frequencyPenalty?: number | null;
}
