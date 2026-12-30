import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';

export type AgentCognitiveKind = 'system1' | 'system2';
export type System2Backend = 'model' | 'acp';

export type AgentModelSummary = {
  id: string;
  interactionKind?: 'generative' | 'choice' | 'embedding' | 'transcription' | 'media' | null;
};

export function currentModelSequence(agent: AgentResponse): string[] {
  const sequence = agent.executionSequence ?? [];
  if (sequence[0]?.type === 'acp') return [];
  const fromSequence = sequence.filter((entry) => entry.type === 'model').map((entry) => String(entry.id));
  if (fromSequence.length) return fromSequence;
  const primary = agent.model?.id ? [String(agent.model.id)] : [];
  const fallbacks = (agent.fallbackModelIds ?? []).map((id) => String(id));
  return [...primary, ...fallbacks];
}

export function currentAcpId(agent: AgentResponse): string {
  const sequence = agent.executionSequence ?? [];
  if (sequence[0]?.type === 'acp') return String(sequence[0].id);
  return String(sequence.find((entry) => entry.type === 'acp')?.id ?? agent.acpProvider?.id ?? '');
}

/** Model fallbacks configured after the primary ACP backend in the execution sequence. */
export function currentAcpFallbackModelSequence(agent: AgentResponse): string[] {
  const sequence = agent.executionSequence ?? [];
  if (sequence[0]?.type !== 'acp') return [];
  return sequence
    .slice(1)
    .filter((entry) => entry.type === 'model')
    .map((entry) => String(entry.id));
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

export function resolveAgentCognitiveKind(agent: AgentResponse, models: AgentModelSummary[] = []): AgentCognitiveKind {
  if (agent.cognitiveKind === 'system1') return 'system1';
  if (agent.cognitiveKind === 'system2') return 'system2';
  const sequence = currentModelSequence(agent);
  const acpId = currentAcpId(agent);
  const primary =
    models.find((model) => model.id === sequence[0]) ??
    (agent.model?.id
      ? {
          id: String(agent.model.id),
          interactionKind: agent.model.interactionKind as never,
        }
      : undefined);
  return deriveCognitiveKind(acpId, primary);
}

export function isSystemOneAgent(agent: AgentResponse, models: AgentModelSummary[] = []): boolean {
  return resolveAgentCognitiveKind(agent, models) === 'system1';
}
