import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

export type AgentCognitiveKind = 'system1' | 'system2';
export type System2Backend = 'model' | 'acp';

export type AgentModelSummary = {
  id: string;
  interactionKind?: 'generative' | 'choice' | null;
};

export function currentModelSequence(agent: AgentResponse): string[] {
  const fromSequence = (agent.executionSequence ?? []).filter((entry) => entry.type === 'model').map((entry) => String(entry.id));
  if (fromSequence.length) return fromSequence;
  const primary = agent.model?.id ? [String(agent.model.id)] : [];
  const fallbacks = (agent.fallbackModelIds ?? []).map((id) => String(id));
  return [...primary, ...fallbacks];
}

export function currentAcpId(agent: AgentResponse): string {
  return String(agent.executionSequence?.find((entry) => entry.type === 'acp')?.id ?? agent.acpProvider?.id ?? '');
}

export function isChoiceModel(model?: AgentModelSummary | null): boolean {
  return model?.interactionKind === 'choice';
}

export function deriveCognitiveKind(acpId: string, primaryModel?: AgentModelSummary | null): AgentCognitiveKind {
  if (acpId) return 'system2';
  return isChoiceModel(primaryModel) ? 'system1' : 'system2';
}

export function deriveSystem2Backend(acpId: string): System2Backend {
  return acpId ? 'acp' : 'model';
}

export function resolveAgentCognitiveKind(agent: AgentResponse, models: AgentModelSummary[]): AgentCognitiveKind {
  const sequence = currentModelSequence(agent);
  const acpId = currentAcpId(agent);
  const primary =
    models.find((model) => model.id === sequence[0]) ??
    (agent.model?.id ? { id: String(agent.model.id), interactionKind: agent.model.interactionKind as never } : undefined);
  return deriveCognitiveKind(acpId, primary);
}

export function isSystemOneAgent(agent: AgentResponse, models: AgentModelSummary[] = []): boolean {
  return resolveAgentCognitiveKind(agent, models) === 'system1';
}
