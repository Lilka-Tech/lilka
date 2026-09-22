type ContextWindowAgent = {
  id: string;
  model?: { contextWindow?: number | null } | null;
  toolCallPermissions?: Array<{ kind: string; advisorAgentId?: string | null }>;
};

/** Returns the smallest declared generative window reachable by this agent composition. */
export function resolveChatContextWindow(agent: ContextWindowAgent | null | undefined, agents: ContextWindowAgent[]): number | null {
  if (!agent) return null;
  const windows = [agent.model?.contextWindow];
  for (const permission of agent.toolCallPermissions ?? []) {
    if (permission.kind !== 'advisor' || !permission.advisorAgentId) continue;
    windows.push(agents.find((candidate) => candidate.id === permission.advisorAgentId)?.model?.contextWindow);
  }
  const declared = windows.filter((value): value is number => typeof value === 'number' && value > 0);
  return declared.length ? Math.min(...declared) : null;
}
