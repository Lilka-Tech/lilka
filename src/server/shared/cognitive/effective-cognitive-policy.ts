import { createHash } from 'node:crypto';
import {
  COGNITIVE_OPERATIONS,
  type CognitiveOperation,
  type CognitivePolicy,
  CognitivePolicySchema,
  type CognitiveRoute,
  parseRuntimeCognitivePolicy,
} from '../types/cognitive-policy';

export type EffectivePolicySource = 'agent' | 'project_default' | 'project_restriction';
export type CognitiveCompatibilityDiagnostic = { code: string; operation?: CognitiveOperation; message: string };

export type EffectiveCognitivePolicy = CognitivePolicy & {
  effectivePolicyHash: string;
  provenance: Record<string, { source: EffectivePolicySource }>;
  confirmationRequirements: string[];
  compatibilityDiagnostics: CognitiveCompatibilityDiagnostic[];
};

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

function unique<T>(values: T[], key: (value: T) => string): T[] {
  return [...new Map(values.map((value) => [key(value), value])).values()];
}

function intersectAllowlist(agent: string[], project: string[]): string[] {
  if (!agent.length) return [...project];
  if (!project.length) return [...agent];
  const allowed = new Set(project);
  return agent.filter((entry) => allowed.has(entry));
}

function restrictRoute(agent: CognitiveRoute, project: CognitiveRoute): CognitiveRoute {
  return {
    ...agent,
    timeoutMs: Math.min(agent.timeoutMs, project.timeoutMs),
    maxRetries: Math.min(agent.maxRetries, project.maxRetries),
    minConfidence: Math.max(agent.minConfidence ?? 0, project.minConfidence ?? 0) || undefined,
    onUnsupported: agent.onUnsupported === 'error' || project.onUnsupported === 'error' ? 'error' : 'skip',
  };
}

function minimumDefined(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return Math.min(left, right);
}

export function resolveEffectiveCognitivePolicy(input: {
  agent: CognitivePolicy;
  project?: CognitivePolicy | null;
  projectEnabled?: boolean;
  agentConfirmationRequirements?: string[];
  projectConfirmationRequirements?: string[];
}): EffectiveCognitivePolicy {
  const agent = parseRuntimeCognitivePolicy(input.agent);
  const project = input.projectEnabled === false || !input.project ? null : parseRuntimeCognitivePolicy(input.project);
  const provenance: EffectiveCognitivePolicy['provenance'] = {};
  const routes = resolveRoutes(agent, project, provenance);
  const restrictions = resolveRestrictions(agent, project, provenance);

  const policy = CognitivePolicySchema.parse({
    ...agent,
    controller: Object.keys(agent.routes).length ? agent.controller : (project?.controller ?? agent.controller),
    routes,
    ...restrictions,
    memory: restrictMemory(agent, project),
    knowledge: restrictKnowledge(agent, project),
    children: restrictChildren(agent, project),
  });
  const confirmationRequirements = unique(
    [...(input.agentConfirmationRequirements ?? []), ...(project ? (input.projectConfirmationRequirements ?? []) : [])],
    (entry) => entry,
  );
  if (project && input.projectConfirmationRequirements?.length) provenance.confirmationRequirements = { source: 'project_restriction' };
  const compatibilityDiagnostics = collectCompatibilityDiagnostics(policy);
  const effectivePolicyHash = createHash('sha256').update(canonical({ policy, confirmationRequirements })).digest('hex');
  return { ...policy, provenance, confirmationRequirements, compatibilityDiagnostics, effectivePolicyHash };
}

function resolveRoutes(
  agent: CognitivePolicy,
  project: CognitivePolicy | null,
  provenance: EffectiveCognitivePolicy['provenance'],
): CognitivePolicy['routes'] {
  const routes: CognitivePolicy['routes'] = {};
  for (const operation of COGNITIVE_OPERATIONS) {
    const agentRoute = agent.routes[operation];
    const projectRoute = project?.routes[operation];
    if (!agentRoute && projectRoute) {
      routes[operation] = projectRoute;
      provenance[`routes.${operation}`] = { source: 'project_default' };
      continue;
    }
    if (!agentRoute) continue;
    routes[operation] = projectRoute ? restrictRoute(agentRoute, projectRoute) : agentRoute;
    provenance[`routes.${operation}`] = { source: 'agent' };
    if (projectRoute) provenance[`routes.${operation}.limits`] = { source: 'project_restriction' };
  }
  return routes;
}

function resolveRestrictions(
  agent: CognitivePolicy,
  project: CognitivePolicy | null,
  provenance: EffectiveCognitivePolicy['provenance'],
): Pick<CognitivePolicy, 'deniedEngines' | 'toolFilter'> {
  const deniedEngines = unique([...(agent.deniedEngines ?? []), ...(project?.deniedEngines ?? [])], (entry) => `${entry.kind}:${entry.id}`);
  if (project) {
    provenance.deniedEngines = { source: 'project_restriction' };
    provenance.toolFilter = { source: 'project_restriction' };
  }
  return { deniedEngines, toolFilter: restrictTools(agent.toolFilter, project?.toolFilter) };
}

function restrictTools(agent: CognitivePolicy['toolFilter'], project: CognitivePolicy['toolFilter'] | undefined): CognitivePolicy['toolFilter'] {
  const projectDenied = project ? project.denied : [];
  const projectAllowed = project ? project.allowed : [];
  const denied = unique([...agent.denied, ...projectDenied], (entry) => entry);
  const allowed = intersectAllowlist(agent.allowed, projectAllowed);
  const denyAll = shouldDenyAllTools(agent, project, allowed);
  return { denied, allowed, ...(denyAll ? { denyAll: true } : {}) };
}

function shouldDenyAllTools(
  agent: CognitivePolicy['toolFilter'],
  project: CognitivePolicy['toolFilter'] | undefined,
  allowed: string[],
): boolean {
  if (agent.denyAll || project?.denyAll) return true;
  return agent.allowed.length > 0 && Boolean(project?.allowed.length) && allowed.length === 0;
}

function restrictMemory(agent: CognitivePolicy, project: CognitivePolicy | null): CognitivePolicy['memory'] {
  if (!project) return agent.memory;
  return {
    ...agent.memory,
    retrieval: agent.memory.retrieval && project.memory.retrieval,
    scopes: agent.memory.scopes.filter((scope) => project.memory.scopes.includes(scope)),
    maxResults: Math.min(agent.memory.maxResults, project.memory.maxResults),
    writeMode: agent.memory.writeMode === 'disabled' || project.memory.writeMode === 'disabled' ? 'disabled' : 'tools',
  };
}

function restrictKnowledge(agent: CognitivePolicy, project: CognitivePolicy | null): CognitivePolicy['knowledge'] {
  return project ? { ...agent.knowledge, retrieval: agent.knowledge.retrieval && project.knowledge.retrieval } : agent.knowledge;
}

function restrictChildren(agent: CognitivePolicy, project: CognitivePolicy | null): CognitivePolicy['children'] {
  if (!project) return agent.children;
  return {
    ...agent.children,
    maxCalls: minimumDefined(agent.children.maxCalls, project.children.maxCalls),
    maxConcurrent: minimumDefined(agent.children.maxConcurrent, project.children.maxConcurrent),
    maxDepth: minimumDefined(agent.children.maxDepth, project.children.maxDepth),
  };
}

function collectCompatibilityDiagnostics(policy: CognitivePolicy): CognitiveCompatibilityDiagnostic[] {
  const diagnostics = COGNITIVE_OPERATIONS.flatMap((operation) =>
    policy.routes[operation] && !policy.routes[operation]?.engines.length
      ? [{ code: 'empty_route', operation, message: `${operation} has no configured engine` }]
      : [],
  );
  if (!policy.routes.loop?.engines.length)
    diagnostics.push({ code: 'operation_disabled', operation: 'loop', message: 'loop has no effective engine' });
  return diagnostics;
}

export function effectiveRouteSource(policy: EffectiveCognitivePolicy, operation: CognitiveOperation): EffectivePolicySource | undefined {
  return policy.provenance[`routes.${operation}`]?.source;
}
