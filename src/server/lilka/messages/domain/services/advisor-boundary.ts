import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { advisorToolNamesFor } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import { type AdvisorPolicy, resolveAdvisorPolicy } from '@/server/shared/types/advisor-policy';
import type { ResolvedAgentCapabilities } from './agent-capability-resolver.service';

function identity(permission: ToolCallPermissionEntity): string {
  return `${permission.kind}:${permission.toolId ?? permission.mcpId ?? permission.skillId ?? permission.advisorAgentId ?? ''}`;
}

/** Every ancestor grant remains authoritative; a nested link can only narrow it. */
export function intersectAdvisorPolicies(child: AdvisorPolicy, ...ancestors: AdvisorPolicy[]): AdvisorPolicy {
  const all = [child, ...ancestors];
  return {
    ...child,
    control: all.every((policy) => policy.control === 'transfer') ? 'transfer' : 'consult',
    context: {
      maxChars: Math.min(...all.map((policy) => policy.context.maxChars)),
      includeMemory: all.every((policy) => policy.context.includeMemory),
      includeKnowledge: all.every((policy) => policy.context.includeKnowledge),
    },
    permissions: {
      toolNames: child.permissions.toolNames.filter((name) => ancestors.every((policy) => policy.permissions.toolNames.includes(name))),
      readOnlyMcpNames: child.permissions.readOnlyMcpNames.filter((name) => ancestors.every((policy) => policy.permissions.readOnlyMcpNames.includes(name))),
    },
    limits: {
      maxCalls: Math.min(...all.map((policy) => policy.limits.maxCalls)),
      maxDepth: Math.min(...all.map((policy) => policy.limits.maxDepth)),
      timeoutMs: Math.min(...all.map((policy) => policy.limits.timeoutMs)),
      maxOutputTokens: Math.min(...all.map((policy) => policy.limits.maxOutputTokens)),
    },
  };
}

export function intersectAdvisorCapabilitySnapshot(live: ResolvedAgentCapabilities, snapshot?: ToolCallPermissionEntity[]): ResolvedAgentCapabilities {
  if (!snapshot) return live;
  const accepted = new Map(snapshot.map((permission) => [identity(permission), permission]));
  return {
    ...live,
    toolPermissions: live.toolPermissions
      .filter((permission) => accepted.has(identity(permission)))
      .map((permission) => {
        const prior = accepted.get(identity(permission));
        return permission.kind === 'advisor'
          ? ({
              ...permission,
              advisorPolicy: intersectAdvisorPolicies(resolveAdvisorPolicy(permission.advisorPolicy), resolveAdvisorPolicy(prior?.advisorPolicy)),
            } as ToolCallPermissionEntity)
          : permission;
      }),
  };
}

function isAdvisorPermissionAllowed(
  permission: ToolCallPermissionEntity,
  permitted: ReadonlyMap<string, ToolCallPermissionEntity>,
  toolNames: ReadonlySet<string>,
  advisorNames: ReadonlyMap<string, string>,
  readOnlyMcpNames: ReadonlySet<string>,
): boolean {
  if (!permitted.has(identity(permission))) return false;
  switch (permission.kind) {
    case 'tool':
      return permission.tool ? toolNames.has(permission.tool.name) : false;
    case 'advisor': {
      const advisorName = permission.advisorAgentId ? advisorNames.get(permission.advisorAgentId) : undefined;
      return advisorName ? toolNames.has(advisorName) : false;
    }
    case 'mcp':
      return permission.mcp ? readOnlyMcpNames.has(permission.mcp.name) : false;
    default:
      return false;
  }
}

export function narrowAdvisorCapabilities(
  child: ResolvedAgentCapabilities,
  caller: ResolvedAgentCapabilities,
  policy: AdvisorPolicy,
  options?: { readonly allowReadOnlyMcps?: boolean },
): ResolvedAgentCapabilities {
  const permitted = new Map(caller.toolPermissions.map((permission) => [identity(permission), permission]));
  const names = new Set(policy.permissions.toolNames);
  const readOnlyMcpNames = new Set(options?.allowReadOnlyMcps ? policy.permissions.readOnlyMcpNames : []);
  const advisors = child.toolPermissions.flatMap((permission) =>
    permission.kind === 'advisor' && permission.advisorAgentId ? [{ id: permission.advisorAgentId, name: permission.advisorAgent?.name ?? 'advisor' }] : [],
  );
  const advisorNames = advisorToolNamesFor(advisors);
  const toolPermissions = child.toolPermissions
    .filter((permission) => isAdvisorPermissionAllowed(permission, permitted, names, advisorNames, readOnlyMcpNames))
    .map((permission) =>
      permission.kind === 'advisor'
        ? ({
            ...permission,
            advisorPolicy: intersectAdvisorPolicies(
              resolveAdvisorPolicy(permission.advisorPolicy),
              resolveAdvisorPolicy(permitted.get(identity(permission))?.advisorPolicy),
              policy,
            ),
          } as ToolCallPermissionEntity)
        : permission,
    );
  // Skills and MCPs may contain indirect commands or model calls. A tool-name grant does not grant them wholesale.
  return { toolPermissions, skills: [] };
}

export function narrowAdvisorContext(child: AgentEntity, caller: AgentEntity, policy: AdvisorPolicy): AgentEntity {
  const result = { ...child } as AgentEntity;
  result.injectKnowledgeContext = policy.context.includeKnowledge && caller.injectKnowledgeContext && child.injectKnowledgeContext;
  result.knowledgeLabIds = policy.context.includeKnowledge ? (child.knowledgeLabIds ?? []).filter((id) => caller.knowledgeLabIds?.includes(id)) : [];
  return result;
}

/** Per-run attempts, including failures, are bounded; the caller owns and releases the ledger. */
export function reserveAdvisorCall(ledger: Map<string, number>, targetId: string, policy: AdvisorPolicy): void {
  const previous = ledger.get(targetId) ?? 0;
  if (previous >= policy.limits.maxCalls) throw new Error('advisor_call_limit');
  ledger.set(targetId, previous + 1);
}

export function createAdvisorRunBudget() {
  return { attempts: 0, active: 0 };
}

/** Aggregate principal limits also apply to generative tool calling; failures consume an attempt. */
export function reserveAdvisorRun(budget: ReturnType<typeof createAdvisorRunBudget>, limits: { maxCalls: number; maxConcurrent: number }): () => void {
  if (budget.attempts >= limits.maxCalls) throw new Error('advisor_total_call_limit');
  if (budget.active >= limits.maxConcurrent) throw new Error('advisor_concurrency_limit');
  budget.attempts++;
  budget.active++;
  let released = false;
  return () => {
    if (!released) budget.active--;
    released = true;
  };
}
