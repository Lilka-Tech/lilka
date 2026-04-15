export interface ToolPermissionInput {
  tool?: { name: string } | null;
  needsApproval: boolean;
}

export interface ToolSetBuildOptions {
  currentDepth?: number;
  maxDepth?: number;
  subagentToolNames?: string[];
}
