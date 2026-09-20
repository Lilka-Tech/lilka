export const RUNTIME_CONTEXT_BEHAVIOR_KEYS = [
  'agent-controller',
  'memory-context',
  'knowledge-context',
  'context-filter',
  'tool-routing',
  'reasoning-auxiliary',
  'generation-auxiliary',
  'coding-auxiliary',
  'memory-write-tool',
  'subagent-delegation',
  'workflow-transition',
] as const;

/** Behaviors that map 1:1 to named cognitive runtime tools (model chosen per tool). */
export const COGNITIVE_RUNTIME_TOOL_BEHAVIOR_KEYS = [
  'reasoning-auxiliary',
  'generation-auxiliary',
  'coding-auxiliary',
  'memory-write-tool',
  'subagent-delegation',
  'workflow-transition',
] as const satisfies readonly RuntimeContextBehaviorKey[];

export type RuntimeContextBehaviorKey = (typeof RUNTIME_CONTEXT_BEHAVIOR_KEYS)[number];

export type RuntimeContextBehaviorSnapshot = {
  enabled: boolean;
  prompts: Record<string, string>;
};

export function isRuntimeContextBehaviorKey(key: string): key is RuntimeContextBehaviorKey {
  return (RUNTIME_CONTEXT_BEHAVIOR_KEYS as readonly string[]).includes(key);
}
