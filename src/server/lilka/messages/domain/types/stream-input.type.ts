import type { WorkspaceContext } from './workspace-context.type';

export interface StreamInput {
  taskId: string;
  userPrompt: string;
  agentId: string;
  context?: WorkspaceContext;
}
