export interface AgentToolPermissionInput {
  toolId: string;
}

export interface AgentToolPermissionData {
  agentId: string;
  toolId: string;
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
