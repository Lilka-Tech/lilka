import type { AgentSnapshot } from './agent-snapshot.type';
import type { ModelSnapshot } from './model-snapshot.type';

export interface ExecuteSubagentParams {
  parentAgent: AgentSnapshot;
  model: ModelSnapshot;
  prompt: string;
  systemPrompt: string;
  depth: number;
}

export interface ExecuteTeamParams {
  parentAgent: AgentSnapshot;
  model: ModelSnapshot;
  objective: string;
  suggestedTasks: string[];
  leaderSystemPrompt: string;
  depth: number;
}

export interface SubagentToolCallArgs {
  prompt?: string;
  systemPrompt?: string;
  objective?: string;
  suggestedTasks?: string[];
  leaderSystemPrompt?: string;
}
