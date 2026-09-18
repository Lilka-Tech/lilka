import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { UUID } from '@/server/shared/types/uuid';
import type { MemoryScopeCandidate, SubagentCandidate } from '../../domain/types/decision.types';

export type ResolveSubagentCandidatesInput = {
  toolPermissions?: Pick<ToolCallPermissionEntity, 'kind' | 'advisorAgentId' | 'advisorAgent'>[];
};

/** Maps granted advisor permissions into subagent routing candidates (CR-01 / D3). */
export function resolveSubagentCandidates(input: ResolveSubagentCandidatesInput): SubagentCandidate[] {
  const seen = new Set<string>();
  const candidates: SubagentCandidate[] = [];

  for (const permission of input.toolPermissions ?? []) {
    if (permission.kind !== ToolCallPermissionKind.ADVISOR || !permission.advisorAgentId) continue;
    const agentId = String(permission.advisorAgentId);
    if (seen.has(agentId)) continue;
    seen.add(agentId);
    candidates.push({
      agentId: permission.advisorAgentId as UUID,
      name: permission.advisorAgent?.name ?? 'advisor',
      description: permission.advisorAgent?.description ?? undefined,
    });
  }

  return candidates;
}

export type ResolveMemoryCandidatesInput = {
  /** When false, USER/PROJECT scopes are omitted even if a bundle is present. */
  injectMemory?: boolean;
  projectId?: string | null;
  memoryContext?: MemoryContextBundle | null;
  agencyId?: string | null;
  conversationId?: string | null;
};

/** Derives authorized memory scopes for D4 routing from the active turn context. */
export function resolveMemoryCandidates(input: ResolveMemoryCandidatesInput): MemoryScopeCandidate[] {
  const scopes: MemoryScopeCandidate[] = [];
  const injectMemory = input.injectMemory !== false;

  if (injectMemory && (input.memoryContext?.userMemory || !input.projectId)) {
    scopes.push({ scope: 'USER', authorized: true });
  }
  if (injectMemory && input.projectId) {
    scopes.push({ scope: 'PROJECT', authorized: true });
  }
  if (input.agencyId) {
    scopes.push({ scope: 'AGENCY', authorized: true });
  }
  if (input.conversationId) {
    scopes.push({ scope: 'SESSION', authorized: true });
  }

  return scopes;
}
