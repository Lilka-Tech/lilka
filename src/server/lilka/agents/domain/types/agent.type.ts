export interface AgentToolPermissionInput {
  toolId: string;
  needsApproval: boolean;
}

/** Persistence shape for creating/updating a tool permission row. */
export interface AgentToolPermissionData {
  agentId: string;
  toolId: string;
  needsApproval: boolean;
}

export interface AgentCreateData {
  name: string;
  description: string;
  systemPrompt: string;
  modelId?: string;
  toolPermissions?: AgentToolPermissionInput[];
  skillIds?: string[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}

export interface AgentUpdateData {
  id: string;
  name?: string;
  description?: string;
  systemPrompt?: string;
  modelId?: string | null;
  toolPermissions?: AgentToolPermissionInput[];
  skillIds?: string[];
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
}
