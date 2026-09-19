import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { CognitiveOperationUnsupportedError } from '@/server/lilka/cognitive-runtime/domain/services/cognitive-operation-error';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import type { ResolvedExecutionEntry } from '@/server/shared/types/execution-sequence';
import type { UUID } from '@/server/shared/types/uuid';

function parseOptionalJsonArray(value?: string | null): string[] | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : undefined;
  } catch {
    return undefined;
  }
}

function parseOptionalJsonRecord(value?: string | null): Record<string, string> | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : undefined;
  } catch {
    return undefined;
  }
}

/** Resolves the ordered execution backends for an agent, including implicit ACP/model fallbacks. */
export function resolveAgentExecutionEntries(agent: AgentEntity): ResolvedExecutionEntry[] {
  if (agent.cognitivePolicy) {
    const policy = agent.cognitivePolicy;
    if (policy.controller === 'closed') {
      const runtime = createSystem1RuntimeModel(agent);
      return [{ type: 'model', id: runtime.id, entity: runtime }];
    }
    const route = policy.routes.loop;
    if (!route?.engines.length) throw new CognitiveOperationUnsupportedError('loop', 'operation_disabled');
    const hydrated = [...(agent.resolvedCognitiveEngines ?? []), ...(agent.resolvedExecutionSequence ?? [])];
    if (agent.model) hydrated.push({ type: 'model', id: agent.model.id, entity: agent.model });
    if (agent.acpProvider) hydrated.push({ type: 'acp', id: agent.acpProvider.id, entity: agent.acpProvider });
    return route.engines.map((ref) => {
      if (policy.deniedEngines.some((denied) => denied.kind === ref.kind && denied.id === ref.id))
        throw new CognitiveOperationUnsupportedError('loop', 'engine_denied', ref);
      const entry = hydrated.find((candidate) => candidate.type === ref.kind && candidate.id === ref.id);
      if (!entry) throw new CognitiveOperationUnsupportedError('loop', 'engine_unavailable', ref);
      return entry;
    });
  }
  if (agent.executionStrategy === ExecutionStrategy.SYSTEM_1_ONLY) {
    const runtime = createSystem1RuntimeModel(agent);
    return [{ type: 'model', id: runtime.id, entity: runtime }];
  }
  if (agent.resolvedExecutionSequence?.length) return agent.resolvedExecutionSequence;

  const entries: ResolvedExecutionEntry[] = [];
  if (agent.acpProvider) {
    entries.push({ type: 'acp', id: agent.acpProvider.id as UUID, entity: agent.acpProvider });
  } else if (agent.acpCommand) {
    entries.push({
      type: 'acp',
      id: agent.id,
      entity: {
        id: agent.id,
        name: agent.name,
        command: agent.acpCommand,
        args: parseOptionalJsonArray(agent.acpArgs),
        envData: parseOptionalJsonRecord(agent.acpEnv),
      },
    });
  }

  for (const provider of agent.fallbackAcpProviders ?? []) {
    entries.push({ type: 'acp', id: provider.id as UUID, entity: provider });
  }

  if (entries.length === 0 && agent.model) {
    entries.push({ type: 'model', id: agent.model.id as UUID, entity: agent.model });
  }

  return entries;
}

/** Metadata for the shared local executor, never a persisted or resolved generative model. */
export function createSystem1RuntimeModel(agent: Pick<AgentEntity, 'id' | 'decisionModelId'>): ModelEntity {
  return Object.assign(new ModelEntity(), {
    id: agent.decisionModelId ?? agent.id,
    name: 'System 1 Only',
    supportsTools: true,
    supportsStreaming: true,
  });
}
