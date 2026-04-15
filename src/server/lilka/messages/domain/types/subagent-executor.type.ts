import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';

export interface ExecuteSubagentParams {
  parentAgent: AgentEntity;
  model: ModelEntity;
  prompt: string;
  systemPrompt?: string;
  depth: number;
}

export interface ExecuteTeamParams {
  parentAgent: AgentEntity;
  model: ModelEntity;
  objective: string;
  suggestedTasks: string[];
  leaderSystemPrompt?: string;
  depth: number;
}

export interface SubagentToolCallArgs {
  prompt?: string;
  systemPrompt?: string;
  objective?: string;
  suggestedTasks?: string[];
  leaderSystemPrompt?: string;
}
