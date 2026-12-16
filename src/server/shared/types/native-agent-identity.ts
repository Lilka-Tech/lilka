export const NATIVE_AGENT_NAMES = ['lilkagent', 'Assistente Geral', 'Orch', 'Operational Memory Curator', 'Investigative Memory Archivist'] as const;
export function hasNativeAgentName(name?: string | null): boolean {
  return NATIVE_AGENT_NAMES.some((native) => native.toLocaleLowerCase() === name?.trim().toLocaleLowerCase());
}
export function isNativeAgentIdentity(agent: { type?: string | null; name?: string | null }): boolean {
  return agent.type === 'system' || hasNativeAgentName(agent.name);
}
