import { z } from 'zod';
import { ExecutionStrategy } from '@/server/shared/enums/cognitive-runtime/execution-strategy.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export const COGNITIVE_OPERATIONS = [
  'loop',
  'reasoning',
  'generation',
  'coding',
  'tool_selection',
  'tool_arguments',
  'memory_selection',
  'memory_write',
  'knowledge_selection',
  'context_selection',
  'subagent_selection',
  'workflow_transition',
] as const;

export const COGNITIVE_CAPABILITIES = [
  'selection',
  'ranking',
  'generation',
  'reasoning',
  'coding',
  'vision',
  'structured_output',
  'confidence',
  'speculative_fan_out',
  'tool_calling',
  'external_loop',
] as const;

export type CognitiveOperation = (typeof COGNITIVE_OPERATIONS)[number];
export type CognitiveCapability = (typeof COGNITIVE_CAPABILITIES)[number];

/** Each list contains alternatives; controller and argument shape further restrict the required capability at execution. */
// biome-ignore-start lint/style/useNamingConvention: Operation keys are the persisted CognitivePolicy contract.
export const COGNITIVE_OPERATION_REQUIREMENTS = {
  loop: ['selection', 'generation'],
  reasoning: ['reasoning'],
  generation: ['generation'],
  coding: ['coding'],
  tool_selection: ['selection'],
  tool_arguments: ['selection', 'generation'],
  memory_selection: ['selection', 'ranking'],
  memory_write: ['generation'],
  knowledge_selection: ['selection', 'ranking'],
  context_selection: ['selection', 'ranking'],
  subagent_selection: ['selection'],
  workflow_transition: ['selection'],
} as const satisfies Record<CognitiveOperation, readonly CognitiveCapability[]>;
// biome-ignore-end lint/style/useNamingConvention: Operation keys are the persisted CognitivePolicy contract.

export const COGNITIVE_FALLBACK_TRIGGERS = ['error', 'timeout', 'low_confidence', 'invalid_decision', 'stale', 'unsupported'] as const;

export const CognitiveEngineRefSchema = z.object({ kind: z.enum(['decision', 'model', 'acp']), id: UuidSchema }).strict();
export type CognitiveEngineRef = z.infer<typeof CognitiveEngineRefSchema>;

function validateUniqueEngines(engines: CognitiveEngineRef[], context: z.RefinementCtx): void {
  const seen = new Set<string>();
  engines.forEach((engine, index) => {
    const key = `${engine.kind}:${engine.id}`;
    if (seen.has(key)) context.addIssue({ code: 'custom', path: [index], message: `Duplicate engine ${key}` });
    seen.add(key);
  });
}

export const CognitiveRouteSchema = z
  .object({
    engines: z.array(CognitiveEngineRefSchema).superRefine(validateUniqueEngines),
    fallbackOn: z
      .array(z.enum(COGNITIVE_FALLBACK_TRIGGERS))
      .refine((triggers) => new Set(triggers).size === triggers.length, 'Duplicate fallback trigger')
      .default([]),
    onUnsupported: z.enum(['error', 'skip']).default('error'),
    escalateTo: z.enum(['reasoning', 'generation', 'coding']).optional(),
    timeoutMs: z.number().int().min(100).max(300_000).default(30_000),
    maxRetries: z.number().int().min(0).max(5).default(0),
    minConfidence: z.number().min(0).max(1).optional(),
    preferSpeculativeFanOut: z.boolean().default(true),
  })
  .strict();

export type CognitiveRoute = z.infer<typeof CognitiveRouteSchema>;
export type CognitiveFallbackTrigger = (typeof COGNITIVE_FALLBACK_TRIGGERS)[number];

const SelectionFallbackSchema = z.enum(['retrieval_order', 'skip', 'error']);

const CognitiveMemoryPolicySchema = z
  .object({
    retrieval: z.boolean().default(true),
    scopes: z
      .array(z.enum(MemoryScopeType))
      .refine((scopes) => new Set(scopes).size === scopes.length, 'Duplicate memory scope')
      .default([MemoryScopeType.USER, MemoryScopeType.PROJECT]),
    selectionFallback: SelectionFallbackSchema.default('retrieval_order'),
    writeMode: z.enum(['tools', 'disabled']).default('tools'),
    maxResults: z.number().int().min(0).max(100).default(6),
  })
  .strict();

const CognitiveKnowledgePolicySchema = z
  .object({ retrieval: z.boolean().default(true), selectionFallback: SelectionFallbackSchema.default('retrieval_order') })
  .strict();

const CognitiveChildrenPolicySchema = z
  .object({
    namedPolicy: z.literal('own').default('own'),
    dynamicPolicy: z.literal('inherit_snapshot').default('inherit_snapshot'),
    maxCalls: z.number().int().min(0).max(100).optional(),
    maxConcurrent: z.number().int().min(1).max(16).optional(),
    maxDepth: z.number().int().min(1).max(16).optional(),
  })
  .strict();

const CognitiveToolFilterSchema = z
  .object({
    /** Empty legacy allowed lists mean unrestricted; this flag represents an empty permitted set. */
    denyAll: z.literal(true).optional(),
    denied: z.array(z.string().min(1).max(200)).default([]),
    allowed: z.array(z.string().min(1).max(200)).default([]),
  })
  .strict();

export const CognitivePolicySchema = z
  .object({
    version: z.literal(1),
    preset: z.enum(ExecutionStrategy).optional(),
    controller: z.enum(['generative', 'closed']),
    /** Preserves observational legacy selectors without promoting them to execution authority. */
    decisionParticipation: z.enum(['authority', 'shadow']).optional(),
    routes: z.partialRecord(z.enum(COGNITIVE_OPERATIONS), CognitiveRouteSchema).default({}),
    deniedEngines: z.array(CognitiveEngineRefSchema).superRefine(validateUniqueEngines).default([]),
    toolFilter: CognitiveToolFilterSchema.default({ denied: [], allowed: [] }),
    memory: CognitiveMemoryPolicySchema.prefault({}),
    knowledge: CognitiveKnowledgePolicySchema.prefault({}),
    children: CognitiveChildrenPolicySchema.prefault({}),
  })
  .strict()
  .superRefine((policy, context) => {
    const denied = new Set(policy.deniedEngines.map((engine) => `${engine.kind}:${engine.id}`));
    for (const operation of COGNITIVE_OPERATIONS) {
      const target = policy.routes[operation]?.escalateTo;
      if (target && (['memory_selection', 'knowledge_selection', 'context_selection'] as string[]).includes(operation)) {
        context.addIssue({
          code: 'custom',
          path: ['routes', operation, 'escalateTo'],
          message: 'Context selection cannot escalate to open generation; configure selectionFallback instead',
        });
      }
      if (target && (target === operation || !policy.routes[target]?.engines.length)) {
        context.addIssue({
          code: 'custom',
          path: ['routes', operation, 'escalateTo'],
          message: `Escalation from ${operation} requires a distinct configured target route`,
        });
      }
      const visited = new Set<string>([operation]);
      let next = target;
      while (next) {
        if (visited.has(next)) {
          context.addIssue({ code: 'custom', path: ['routes', operation, 'escalateTo'], message: 'Cognitive escalation cycles are not allowed' });
          break;
        }
        visited.add(next);
        next = policy.routes[next]?.escalateTo;
      }
      policy.routes[operation]?.engines.forEach((engine, index) => {
        const key = `${engine.kind}:${engine.id}`;
        if (denied.has(key)) {
          context.addIssue({
            code: 'custom',
            path: ['routes', operation, 'engines', index],
            message: `Engine ${key} is denied for operation ${operation}`,
          });
        }
      });
    }
  });

export type CognitivePolicy = z.infer<typeof CognitivePolicySchema>;

/** Runtime snapshots add inspection metadata; only the declared policy fields grant authority. */
export function parseRuntimeCognitivePolicy(value: CognitivePolicy): CognitivePolicy {
  const {
    provenance: _provenance,
    confirmationRequirements: _confirmation,
    compatibilityDiagnostics: _diagnostics,
    effectivePolicyHash: _hash,
    ...policy
  } = value as CognitivePolicy & Record<string, unknown>;
  return CognitivePolicySchema.parse(policy);
}
export type CognitivePolicyInput = z.input<typeof CognitivePolicySchema>;

/** Defaults retain the previous execution bound; callers may explicitly permit deliberate iteration. */
export function resolveChildExecutionLimits(policy?: CognitivePolicy | null) {
  return { maxCalls: policy?.children.maxCalls ?? 3, maxConcurrent: policy?.children.maxConcurrent ?? 3, maxDepth: policy?.children.maxDepth ?? 3 };
}
