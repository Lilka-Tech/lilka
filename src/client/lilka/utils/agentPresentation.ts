import { t as uiText } from '@/client/lilka/i18n';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import { isLilkaFreeModel } from '@/server/shared/helpers/lilka-free-model';

// These agents are grouped as system by name in case a legacy row predates the SYSTEM type migration.
const LILKA_ASSISTANT_NAMES = new Set([
  'Assistente Geral',
  'Orch',
  'Improvement Manager',
  'Operational Memory Curator',
  'Investigative Memory Archivist',
  'Conversation Titler',
]);
const SYSTEM_AGENT_NAMES = new Set<string>();

export type AgentSidebarGroupId = 'user' | 'acp' | 'system';

export type AgentSidebarItem = Pick<AgentResponse, 'id' | 'name' | 'description' | 'type' | 'acpCommand' | 'acpProvider' | 'model' | 'displayName'> & {
  executionSequence?: Array<{
    type: string;
    id: string;
    name: string;
    command?: string;
    provider?: { id: string; name: string } | null;
  }>;
};

export function getAgentListLabel(agent: Pick<AgentResponse, 'name' | 'displayName'>): string {
  return agent.displayName ?? agent.name;
}

/**
 * ACP is an execution backend, not an agent "owner" — an ACP agent still uses its own Lilka
 * prompt/tools/skills/memory. The only thing that never applies to it is the Lilka model
 * selector (`ModelEntity`/`ProviderEntity`): when the ACP itself exposes a model choice, it's a
 * dynamic ACP option configured in chat (see `AgentResponse.acpOptions`).
 */
export function isAcpAgent(agent: {
  type?: string;
  acpCommand?: string | null;
  acpProvider?: { id: string } | null;
  executionSequence?: Array<{ type: string }> | null;
}): boolean {
  if (agent.executionSequence && agent.executionSequence.length > 0) {
    return agent.executionSequence[0].type === 'acp';
  }
  return agent.type === 'acp' || Boolean(agent.acpCommand) || Boolean(agent.acpProvider);
}

export function hasAcpExecutionFallback(agent: {
  executionSequence?: Array<{ type: string }> | null;
  fallbackModelIds?: string[] | null;
  fallbackAcpProviderIds?: string[] | null;
}): boolean {
  const sequence = agent.executionSequence ?? [];
  if (sequence[0]?.type === 'acp' && sequence.length > 1) return true;
  if (sequence[0]?.type === 'acp' && (agent.fallbackModelIds?.length ?? 0) > 0) return true;
  return (agent.fallbackAcpProviderIds?.length ?? 0) > 0;
}

/** Chat exposes ACP session options only when ACP is the sole backend (no model/ACP fallbacks). */
export function shouldExposeAcpOptionsInChat(agent: Parameters<typeof isAcpAgent>[0] & Parameters<typeof hasAcpExecutionFallback>[0]): boolean {
  return isAcpAgent(agent) && !hasAcpExecutionFallback(agent);
}

export function getPrimaryAcpProvider(agent: {
  acpProvider?: { id: string; name: string; command: string } | null;
  executionSequence?: Array<{
    type: string;
    id: string;
    name: string;
    command?: string;
  }> | null;
}): { id: string; name: string; command: string } | null {
  const sequenceProvider = agent.executionSequence?.find((entry) => entry.type === 'acp' && entry.command);
  if (sequenceProvider?.command)
    return {
      id: sequenceProvider.id,
      name: sequenceProvider.name,
      command: sequenceProvider.command,
    };
  return agent.acpProvider ?? null;
}

export function getAgentRoleLabel(agent: Pick<AgentResponse, 'type' | 'name'>): string {
  if (LILKA_ASSISTANT_NAMES.has(agent.name) || agent.type === 'system') return uiText('components.system.2bd603');
  if (agent.type === 'acp') return 'ACP';
  return uiText('task-workflow.user.96dd38');
}

export function classifyAgentGroup(agent: AgentSidebarItem): AgentSidebarGroupId {
  if (LILKA_ASSISTANT_NAMES.has(agent.name) || agent.type === 'system' || SYSTEM_AGENT_NAMES.has(agent.name)) return 'system';
  if (isAcpAgent(agent)) return 'acp';
  return 'user';
}

export function toShortAgentId(agentId: string): string {
  return `a_${agentId.slice(0, 6)}`;
}

/** Label for execution column: ACP provider name for ACP agents, model name for LLM agents. */
export function getAgentExecutionLabel(
  agent: Pick<AgentResponse, 'type' | 'acpCommand' | 'acpProvider' | 'model'> & { executionSequence?: Array<{ type: string; name: string }> | null },
): string {
  if (agent.executionSequence && agent.executionSequence.length > 0) {
    return (
      agent.executionSequence[0].name ||
      (agent.executionSequence[0].type === 'acp' ? uiText('components.external.acp.e4f0d1') : uiText('utils.no.model.d9664b'))
    );
  }
  if (isAcpAgent(agent)) {
    if (agent.acpProvider?.name) return agent.acpProvider.name;
    const command = agent.acpCommand?.trim();
    if (command) {
      const shortCommand = command.length > 28 ? `${command.slice(0, 25)}…` : command;
      return shortCommand;
    }
    return uiText('components.external.acp.e4f0d1');
  }
  const modelName = typeof agent.model?.name === 'string' ? agent.model.name.trim() : '';
  return modelName || uiText('utils.no.model.d9664b');
}

/** Whether missing model is a real configuration problem (LLM agents only). */
export function isMissingLlmModel(
  agent: Pick<AgentResponse, 'type' | 'acpCommand' | 'acpProvider' | 'model'> & { executionSequence?: Array<{ type: string }> | null },
): boolean {
  if (agent.executionSequence !== undefined && agent.executionSequence !== null) {
    return agent.executionSequence.length === 0;
  }
  const modelName = typeof agent.model?.name === 'string' ? agent.model.name.trim() : '';
  return !isAcpAgent(agent) && !modelName;
}

export function getAgentSidebarTypeLabel(agent: AgentSidebarItem): string | undefined {
  if (LILKA_ASSISTANT_NAMES.has(agent.name) || agent.type === 'system') return uiText('components.system.c00416');
  return undefined;
}

function normalizeDescription(description?: string | null): string {
  const trimmed = description?.trim().replace(/\s+/gu, ' ');
  return trimmed || '';
}

/** Meta line for sidebar rows — disambiguates duplicate names and shows execution mode. */
export function getAgentSidebarMeta(agent: AgentSidebarItem, duplicateNames: ReadonlySet<string>): string {
  const execution = getAgentExecutionLabel(agent);
  const parts: string[] = [];

  if (duplicateNames.has(agent.name.trim().toLowerCase())) {
    parts.push(toShortAgentId(agent.id));
  }

  const description = normalizeDescription(agent.description);
  if (description) {
    const snippet = description.length > 42 ? `${description.slice(0, 39)}…` : description;
    parts.push(snippet);
  }

  parts.push(execution);
  return parts.join(' · ');
}

export function findDuplicateAgentNames(agents: AgentSidebarItem[]): Set<string> {
  const counts = new Map<string, number>();
  for (const agent of agents) {
    const key = agent.name.trim().toLowerCase();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([name]) => name));
}

export const AGENT_COPY_PREVIEW = uiText('utils.copies.portable.configuration.and.links.global.resources.or.resources.dfc124');

export function describeAgentCopy(report?: AgentResponse['copyReport']): string {
  if (!report) return uiText('utils.existing.copy.opened.source.changes.were.not.applied.d237b0');
  const omitted = report?.omittedProjectPermissionCount ?? 0;
  const parts = [uiText('utils.agent.copied.0855d7')];
  const remapped = report?.remappedPermissions?.length ?? 0;
  if (remapped) parts.push(uiText('utils.dependency.dependencies.linked.to.the.corresponding.resources.in.114d2d', { value0: remapped }));
  if (omitted) parts.push(uiText('utils.dependency.dependencies.from.the.source.project.were.not.426f16', { value0: omitted }));
  parts.push(uiText('utils.secrets.knowledge.memory.and.local.links.are.not.copied.adcaea'));
  if (report?.resetFields.some((field) => ['acpCommand', 'acpArgs', 'acpOptions'].includes(field))) {
    parts.push(uiText('utils.acp.configuration.contained.credentials.and.was.removed.or.reduced.9ad7f2'));
  }
  return parts.join(' ');
}

/** Prepare ACP backends even when a model or the Lilka Free facade runs first. */
export function shouldWarmAcpInChat(
  agent: Parameters<typeof getPrimaryAcpProvider>[0] & {
    model?: { name?: string; provider?: { name?: string } | null } | null;
    fallbackAcpProviderIds?: string[] | null;
  },
): boolean {
  return Boolean(
    getPrimaryAcpProvider(agent) ||
      agent.fallbackAcpProviderIds?.length ||
      isLilkaFreeModel(agent.model) ||
      agent.executionSequence?.some((entry) => entry.type === 'model' && isLilkaFreeModel(entry as { name?: string; provider?: { name?: string } })),
  );
}
