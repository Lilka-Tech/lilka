export enum AgentCognitiveKind {
  SYSTEM_1 = 'system1',
  SYSTEM_2 = 'system2',
}

export function isSystemOneCognitiveKind(
  agent?: {
    cognitiveKind?: string | null;
    model?: { interactionKind?: string | null } | null;
    executionSequence?: ReadonlyArray<{ type?: string }> | null;
  } | null,
): boolean {
  if (agent?.cognitiveKind === AgentCognitiveKind.SYSTEM_1) return true;
  if (agent?.cognitiveKind === AgentCognitiveKind.SYSTEM_2) return false;
  return agent?.executionSequence?.[0]?.type !== 'acp' && agent?.model?.interactionKind === 'choice';
}
