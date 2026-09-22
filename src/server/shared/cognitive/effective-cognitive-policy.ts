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
  const routes: CognitivePolicy['routes'] = {};

  for (const operation of COGNITIVE_OPERATIONS) {
    const agentRoute = agent.routes[operation];
    const projectRoute = project?.routes[operation];
    if (agentRoute) {
      routes[operation] = projectRoute ? restrictRoute(agentRoute, projectRoute) : agentRoute;
      provenance[`routes.${operation}`] = { source: 'agent' };
      if (projectRoute) provenance[`routes.${operation}.limits`] = { source: 'project_restriction' };
    } else if (projectRoute) {
      routes[operation] = projectRoute;
      provenance[`routes.${operation}`] = { source: 'project_default' };
    }
  }

  const deniedEngines = unique([...(agent.deniedEngines ?? []), ...(project?.deniedEngines ?? [])], (entry) => `${entry.kind}:${entry.id}`);
  const deniedTools = unique([...(agent.toolFilter?.denied ?? []), ...(project?.toolFilter?.denied ?? [])], (entry) => entry);
  const allowedTools = intersectAllowlist(agent.toolFilter?.allowed ?? [], project?.toolFilter?.allowed ?? []);
  const denyAll =
    agent.toolFilter.denyAll ||
    project?.toolFilter.denyAll ||
    (agent.toolFilter.allowed.length > 0 && (project?.toolFilter.allowed.length ?? 0) > 0 && allowedTools.length === 0);
  if (project) {
    provenance.deniedEngines = { source: 'project_restriction' };
    provenance.toolFilter = { source: 'project_restriction' };
  }

  const policy = CognitivePolicySchema.parse({
    ...agent,
    controller: Object.keys(agent.routes).length ? agent.controller : (project?.controller ?? agent.controller),
    routes,
    deniedEngines,
    toolFilter: { denied: deniedTools, allowed: allowedTools, ...(denyAll ? { denyAll: true } : {}) },
    memory: project
      ? {
          ...agent.memory,
          retrieval: agent.memory.retrieval && project.memory.retrieval,
          scopes: agent.memory.scopes.filter((scope) => project.memory.scopes.includes(scope)),
          maxResults: Math.min(agent.memory.maxResults, project.memory.maxResults),
          writeMode: agent.memory.writeMode === 'disabled' || project.memory.writeMode === 'disabled' ? 'disabled' : 'tools',
        }
      : agent.memory,
    knowledge: project ? { ...agent.knowledge, retrieval: agent.knowledge.retrieval && project.knowledge.retrieval } : agent.knowledge,
    children: project
      ? {
          ...agent.children,
          maxCalls: minimumDefined(agent.children.maxCalls, project.children.maxCalls),
          maxConcurrent: minimumDefined(agent.children.maxConcurrent, project.children.maxConcurrent),
          maxDepth: minimumDefined(agent.children.maxDepth, project.children.maxDepth),
        }
      : agent.children,
  });
  const confirmationRequirements = unique(
    [...(input.agentConfirmationRequirements ?? []), ...(project ? (input.projectConfirmationRequirements ?? []) : [])],
    (entry) => entry,
  );
  if (project && input.projectConfirmationRequirements?.length) provenance.confirmationRequirements = { source: 'project_restriction' };
  const compatibilityDiagnostics: CognitiveCompatibilityDiagnostic[] = [];
  for (const operation of COGNITIVE_OPERATIONS) {
    if (policy.routes[operation] && !policy.routes[operation]?.engines.length)
      compatibilityDiagnostics.push({ code: 'empty_route', operation, message: `${operation} has no configured engine` });
  }
  if (!policy.routes.loop?.engines.length)
    compatibilityDiagnostics.push({ code: 'operation_disabled', operation: 'loop', message: 'loop has no effective engine' });
  const effectivePolicyHash = createHash('sha256').update(canonical({ policy, confirmationRequirements })).digest('hex');
  return { ...policy, provenance, confirmationRequirements, compatibilityDiagnostics, effectivePolicyHash };
}

export function effectiveRouteSource(policy: EffectiveCognitivePolicy, operation: CognitiveOperation): EffectivePolicySource | undefined {
  return policy.provenance[`routes.${operation}`]?.source;
}
