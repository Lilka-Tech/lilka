export interface MessageStreamInput {
  taskId: string;
  userPrompt: string;
  agentId: string;
  context?: {
    currentPath?: string;
  };
}
