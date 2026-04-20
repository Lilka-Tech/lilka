export interface ToolPermissionInput {
  tool?: { name: string } | null;
}

export interface ToolSetBuildOptions {
  currentDepth?: number;
  maxDepth?: number;
  subagentToolNames?: string[];
}
