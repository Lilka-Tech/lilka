export const SUBAGENT_TOOL_NAMES = ['spawn_subagent', 'spawn_subagent_team'] as const;

export type SubagentToolName = (typeof SUBAGENT_TOOL_NAMES)[number];
