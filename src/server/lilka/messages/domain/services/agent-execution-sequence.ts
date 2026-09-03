import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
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
