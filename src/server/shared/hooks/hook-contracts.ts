import { z } from 'zod';
import { validateAgentPromptTemplate } from './agent-prompt-template';
import { isDecisionMetadataPath } from './hook-decision-prelude.schema';

export const HookEventNameSchema = z.enum([
  'session_start',
  'session_end',
  'session_reset',
  'run_cancel',
  'subagent_start',
  'subagent_stop',
  'user_message_before',
  'user_message_after',
  'agent_message_before',
  'agent_message_after',
  'turn_interrupt',
  'context_limit_reached',
  'context_history_prune',
  'context_compression_before',
  'context_compression_after',
  'tool_calling_before',
  'tool_calling_after',
  'tool_calling_error',
]);

export const HookOwnerSchema = z.object({ type: z.enum(['user', 'project', 'agent']), id: z.uuid() }).strict();

export const HookReferenceSchema = z
  .object({ type: z.enum(['agent', 'agency', 'tool', 'mcp', 'script', 'retrieval', 'transform', 'model']), id: z.string().trim().min(1).max(512) })
  .strict();

const StaticMetadataPathSchema = z.enum([
  'trigger.kind',
  'operation.kind',
  'run.status',
  'tool.name',
  'tool.status',
  'conversation.userMessageCount',
  'conversation.toolErrorCount',
  'context.tokenCount',
  'context.limitTokens',
  'context.contextWindow',
  'engine.capabilities.tools',
  'engine.capabilities.structuredResult',
]);
const MetadataPathSchema = z.union([StaticMetadataPathSchema, z.string().refine(isDecisionMetadataPath, 'HOOK_CONDITION_DECISION_PATH_INVALID')]);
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
      /** Optional explicit model for this hook run, bounded by the agent's allowed engines. */
      model: HookReferenceSchema.refine((r) => r.type === 'model', 'HOOK_REFERENCE_TYPE_MISMATCH').optional(),
      engineSource: z.enum(['agent', 'conversation']).optional(),
      inputTemplate: TemplateSchema.refine(validateAgentPromptTemplate, 'HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED'),
      memoryScope: z.enum(['none', 'user', 'project', 'both']).optional(),
      timeoutMs: z.number().int().min(1).max(3_600_000),
    })
    .strict(),
  z
    .object({
      ...CommonActionSchema,
      kind: z.literal('agency'),
      agency: HookReferenceSchema.refine((r) => r.type === 'agency', 'HOOK_REFERENCE_TYPE_MISMATCH'),
      inputTemplate: TemplateSchema.refine(validateAgentPromptTemplate, 'HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED'),
      awaitResult: z.boolean(),
      memoryScope: z.enum(['none', 'user', 'project', 'both']).optional(),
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
      /** Optional stdin payload (e.g. the JSON event a harness hook expects). */
      inputTemplate: TemplateSchema.default(''),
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

const EFFECTS_BY_EVENT = {
  // biome-ignore-start lint/style/useNamingConvention: HookEventName catalog uses snake_case event names
  session_start: new Set(['run.metadata.patch', 'context.append']),
  session_end: new Set(['run.metadata.patch', 'reaction.dispatch']),
  session_reset: new Set<string>([]),
  run_cancel: new Set<string>([]),
  subagent_start: new Set<string>([]),
  subagent_stop: new Set<string>([]),
  user_message_before: new Set(['context.append', 'context.replace']),
  user_message_after: new Set(['context.append', 'context.replace']),
  agent_message_before: new Set<string>([]),
  agent_message_after: new Set(['reaction.dispatch']),
  turn_interrupt: new Set<string>([]),
  context_limit_reached: new Set(['context.append', 'context.replace']),
  context_history_prune: new Set(['context.replace', 'run.metadata.patch']),
  context_compression_before: new Set(['context.append', 'context.replace']),
  context_compression_after: new Set(['context.append', 'context.replace']),
  tool_calling_before: new Set(['context.append', 'tool.input.patch']),
  tool_calling_after: new Set(['tool.output.patch']),
  // A Hook on tool failure may recover by producing a substitute output (e.g. retry via a cheaper agent).
  tool_calling_error: new Set(['tool.output.patch']),
  // biome-ignore-end lint/style/useNamingConvention: HookEventName catalog uses snake_case event names
} as const satisfies Record<z.infer<typeof HookEventNameSchema>, ReadonlySet<string>>;

export function isEffectAllowedForEvent(event: z.infer<typeof HookEventNameSchema>, effectType: string): boolean {
  return EFFECTS_BY_EVENT[event].has(effectType);
}

export const HookEffectForEventSchema = z
  .object({ event: HookEventNameSchema, effect: HookEffectSchema })
  .strict()
  .superRefine(({ event, effect }, context) => {
    if (!isEffectAllowedForEvent(event, effect.type)) {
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

export type HookEventName = z.infer<typeof HookEventNameSchema>;
export type HookCondition = z.infer<typeof HookConditionSchema>;
export type HookActionConfig = z.infer<typeof HookActionConfigSchema>;
export type ActionFailurePolicy = z.infer<typeof ActionFailurePolicySchema>;
export type HookEffect = z.infer<typeof HookEffectSchema>;
