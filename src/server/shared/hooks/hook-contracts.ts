import { z } from 'zod';
import { validateAgentPromptTemplate } from './agent-prompt-template';

export const HookBoundarySchema = z.enum(['run', 'turn', 'context', 'model', 'tool']);
export const HookPhaseSchema = z.enum(['before', 'after', 'error', 'cancel']);

const SUPPORTED_PHASES = {
  run: new Set(['before', 'after', 'error', 'cancel']),
  turn: new Set(['before', 'after', 'error', 'cancel']),
  context: new Set(['before', 'after', 'error']),
  model: new Set(['before', 'after', 'error', 'cancel']),
  tool: new Set(['before', 'after', 'error', 'cancel']),
} as const;

export const HookEventSchema = z
  .object({ boundary: HookBoundarySchema, phase: HookPhaseSchema })
  .strict()
  .superRefine((event, context) => {
    if (!SUPPORTED_PHASES[event.boundary].has(event.phase)) {
      context.addIssue({ code: 'custom', message: 'HOOK_EVENT_UNSUPPORTED_PHASE', path: ['phase'] });
    }
  });

export const HookOwnerSchema = z.object({ type: z.enum(['user', 'project', 'agent']), id: z.uuid() }).strict();

export const HookReferenceSchema = z
  .object({ type: z.enum(['agent', 'tool', 'mcp', 'script', 'retrieval', 'transform']), id: z.string().trim().min(1).max(512) })
  .strict();

const MetadataPathSchema = z.enum([
  'trigger.kind',
  'operation.kind',
  'run.status',
  'tool.name',
  'tool.status',
  'context.tokenCount',
  'engine.capabilities.tools',
  'engine.capabilities.structuredResult',
]);
const ScalarSchema = z.union([z.string().max(2_000), z.number().finite().min(-1_000_000_000).max(1_000_000_000), z.boolean(), z.null()]);
type ConditionInput =
  | { op: 'all' | 'any'; conditions: ConditionInput[] }
  | { op: 'not'; condition: ConditionInput }
  | { op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in'; path: z.infer<typeof MetadataPathSchema>; value: unknown }
  | { op: 'exists'; path: z.infer<typeof MetadataPathSchema> };

const ConditionNodeSchema: z.ZodType<ConditionInput> = z.lazy(() =>
  z.discriminatedUnion('op', [
    z.object({ op: z.enum(['all', 'any']), conditions: z.array(ConditionNodeSchema).min(1).max(16) }).strict(),
    z.object({ op: z.literal('not'), condition: ConditionNodeSchema }).strict(),
    z.object({ op: z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte']), path: MetadataPathSchema, value: ScalarSchema }).strict(),
    z.object({ op: z.literal('in'), path: MetadataPathSchema, value: z.array(ScalarSchema).min(1).max(64) }).strict(),
    z.object({ op: z.literal('exists'), path: MetadataPathSchema }).strict(),
  ]),
);

function conditionDepth(condition: ConditionInput): number {
  if (condition.op === 'all' || condition.op === 'any') return 1 + Math.max(...condition.conditions.map(conditionDepth));
  if (condition.op === 'not') return 1 + conditionDepth(condition.condition);
  return 1;
}

export const HookConditionSchema = ConditionNodeSchema.superRefine((condition, context) => {
  if (conditionDepth(condition) > 6) context.addIssue({ code: 'custom', message: 'HOOK_CONDITION_DEPTH_EXCEEDED' });
});

const TemplateSchema = z.string().max(100_000);
const CommonActionSchema = {
  id: z.uuid(),
  enabled: z.boolean().default(true),
  order: z.number().int().min(-10_000).max(10_000),
  condition: HookConditionSchema.nullable().default(null),
};
export const HookActionConfigSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...CommonActionSchema,
      kind: z.literal('agent'),
      agent: HookReferenceSchema.refine((r) => r.type === 'agent', 'HOOK_REFERENCE_TYPE_MISMATCH'),
      inputTemplate: TemplateSchema.refine(validateAgentPromptTemplate, 'HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED'),
      timeoutMs: z.number().int().min(1).max(3_600_000),
    })
    .strict(),
  z
    .object({
      ...CommonActionSchema,
      kind: z.literal('command'),
      argv: z.array(TemplateSchema).min(1).max(128),
      cwd: z.enum(['project', 'workspace']),
      timeoutMs: z.number().int().min(1).max(3_600_000),
      outputLimit: z.number().int().min(1).max(10_000_000),
    })
    .strict(),
  z
    .object({
      ...CommonActionSchema,
      kind: z.literal('script'),
      script: HookReferenceSchema.refine((r) => r.type === 'script', 'HOOK_REFERENCE_TYPE_MISMATCH'),
      args: z.array(TemplateSchema).max(128),
      timeoutMs: z.number().int().min(1).max(3_600_000),
      outputLimit: z.number().int().min(1).max(10_000_000),
    })
    .strict(),
  z
    .object({
      ...CommonActionSchema,
      kind: z.literal('tool'),
      tool: HookReferenceSchema.refine((r) => r.type === 'tool', 'HOOK_REFERENCE_TYPE_MISMATCH'),
      inputTemplate: TemplateSchema,
    })
    .strict(),
  z
    .object({
      ...CommonActionSchema,
      kind: z.literal('mcp'),
      server: HookReferenceSchema.refine((r) => r.type === 'mcp', 'HOOK_REFERENCE_TYPE_MISMATCH'),
      toolName: z.string().trim().min(1).max(200),
      inputTemplate: TemplateSchema,
    })
    .strict(),
  z
    .object({
      ...CommonActionSchema,
      kind: z.literal('retrieval'),
      source: HookReferenceSchema.refine((r) => r.type === 'retrieval', 'HOOK_REFERENCE_TYPE_MISMATCH'),
      queryTemplate: TemplateSchema,
      limit: z.number().int().min(1).max(100),
    })
    .strict(),
  z
    .object({
      ...CommonActionSchema,
      kind: z.literal('transform'),
      transform: HookReferenceSchema.refine((r) => r.type === 'transform', 'HOOK_REFERENCE_TYPE_MISMATCH'),
      config: z.record(z.string(), z.json()).default({}),
    })
    .strict(),
]);

export const ActionFailurePolicySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('continue') }).strict(),
  z.object({ kind: z.literal('stop') }).strict(),
  z.object({ kind: z.literal('retry'), maxAttempts: z.number().int().min(1).max(10), delayMs: z.number().int().min(0).max(60_000) }).strict(),
  z.object({ kind: z.literal('fallback'), actionId: z.uuid() }).strict(),
]);

const JsonPatchOperationSchema = z
  .object({ op: z.enum(['add', 'replace', 'remove']), path: z.string().startsWith('/').max(512), value: z.json().optional() })
  .strict();
export const HookEffectSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('context.append'), section: z.enum(['instructions', 'memory', 'knowledge', 'files']), contentRef: z.string().min(1).max(512) })
    .strict(),
  z.object({ type: z.literal('context.replace'), target: z.enum(['messages', 'instructions']), contentRef: z.string().min(1).max(512) }).strict(),
  z.object({ type: z.literal('tool.input.patch'), patch: z.array(JsonPatchOperationSchema).min(1).max(64) }).strict(),
  z.object({ type: z.literal('tool.output.patch'), patch: z.array(JsonPatchOperationSchema).min(1).max(64) }).strict(),
  z.object({ type: z.literal('run.metadata.patch'), patch: z.array(JsonPatchOperationSchema).min(1).max(64) }).strict(),
  z.object({ type: z.literal('reaction.dispatch'), dispatchId: z.uuid() }).strict(),
]);

const EFFECTS_BY_EVENT: Record<string, Set<string>> = {
  'context.before': new Set(['context.append', 'context.replace']),
  'context.after': new Set(['context.append', 'context.replace']),
  'tool.before': new Set(['tool.input.patch']),
  'tool.after': new Set(['tool.output.patch']),
  'run.before': new Set(['run.metadata.patch']),
  'run.after': new Set(['run.metadata.patch', 'reaction.dispatch']),
  'turn.after': new Set(['reaction.dispatch']),
};

export const HookEffectForEventSchema = z
  .object({ event: HookEventSchema, effect: HookEffectSchema })
  .strict()
  .superRefine(({ event, effect }, context) => {
    if (!EFFECTS_BY_EVENT[`${event.boundary}.${event.phase}`]?.has(effect.type)) {
      context.addIssue({ code: 'custom', message: 'HOOK_EFFECT_NOT_ALLOWED', path: ['effect'] });
    }
  });

export const HookActionGraphSchema = z
  .array(z.object({ action: HookActionConfigSchema, failurePolicy: ActionFailurePolicySchema }).strict())
  .max(128)
  .superRefine((entries, context) => {
    const ids = new Set(entries.map(({ action }) => action.id));
    const fallback = new Map(
      entries.flatMap(({ action, failurePolicy }) => (failurePolicy.kind === 'fallback' ? [[action.id, failurePolicy.actionId] as const] : [])),
    );
    for (const [id, target] of fallback) {
      if (!ids.has(target)) context.addIssue({ code: 'custom', message: 'HOOK_FALLBACK_NOT_FOUND', path: [id] });
      const seen = new Set<string>([id]);
      let next: string | undefined = target;
      while (next) {
        if (seen.has(next)) {
          context.addIssue({ code: 'custom', message: 'HOOK_FALLBACK_CYCLE', path: [id] });
          break;
        }
        seen.add(next);
        next = fallback.get(next);
      }
    }
  });

export type HookEvent = z.infer<typeof HookEventSchema>;
export type HookCondition = z.infer<typeof HookConditionSchema>;
export type HookActionConfig = z.infer<typeof HookActionConfigSchema>;
export type ActionFailurePolicy = z.infer<typeof ActionFailurePolicySchema>;
export type HookEffect = z.infer<typeof HookEffectSchema>;
