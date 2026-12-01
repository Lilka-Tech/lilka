import { z } from 'zod';
import {
  ActionFailurePolicySchema,
  HookActionConfigSchema,
  HookConditionSchema,
  HookDecisionPreludeSchema,
  HookEventNameSchema,
  HookOwnerSchema,
} from '@/server/shared/hooks';

export const HookActionDraftSchema = z
  .object({
    config: HookActionConfigSchema,
    failurePolicy: ActionFailurePolicySchema,
    parallel: z.boolean().default(false),
  })
  .strict();
export const HookDefinitionDraftSchema = z
  .object({
    owner: HookOwnerSchema,
    event: HookEventNameSchema,
    resolution: z.enum(['override', 'compose']),
    enabled: z.boolean(),
    order: z.number().int(),
    condition: HookConditionSchema.nullable(),
    decisionPrelude: z.null().optional(),
    actions: z.array(HookActionDraftSchema).min(1).max(128),
  })
  .strict()
  .superRefine((draft, context) => {
    const usesDecision = (condition: z.infer<typeof HookConditionSchema> | null): boolean => {
      if (!condition) return false;
      if (condition.op === 'all' || condition.op === 'any') return condition.conditions.some(usesDecision);
      if (condition.op === 'not') return usesDecision(condition.condition);
      return 'path' in condition && condition.path.startsWith('decision.');
    };
    if (usesDecision(draft.condition)) context.addIssue({ code: 'custom', path: ['condition'], message: 'HOOK_DECISION_CONDITIONS_UNSUPPORTED' });
    draft.actions.forEach((action, index) => {
      if (usesDecision(action.config.condition))
        context.addIssue({ code: 'custom', path: ['actions', index, 'config', 'condition'], message: 'HOOK_DECISION_CONDITIONS_UNSUPPORTED' });
    });
  });
export const HookMutationInputSchema = z
  .object({
    id: z.uuid().optional(),
    draft: HookDefinitionDraftSchema,
    expectedRevision: z.number().int().positive().optional(),
  })
  .strict();
export const HookIdInputSchema = z
  .object({
    id: z.uuid(),
    expectedRevision: z.number().int().positive().optional(),
  })
  .strict();
export const HookOwnerInputSchema = z.object({ owner: HookOwnerSchema }).strict();
export const HookPreviewInputSchema = z
  .object({
    owners: z.object({ user: z.uuid(), project: z.uuid(), agent: z.uuid() }),
    event: HookEventNameSchema,
    metadata: z.record(z.string(), z.unknown()).default({}),
    draft: HookDefinitionDraftSchema.optional(),
    replaceDefinitionId: z.uuid().optional(),
  })
  .strict();
export const HookExecutionInputSchema = z
  .object({
    projectId: z.uuid(),
    conversationId: z.uuid().optional(),
    taskId: z.uuid().optional(),
    generationRunId: z.string().min(1).max(200).optional(),
    cursor: z.string().regex(/^\d+$/).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();
export const HookMigrationDiagnosticsInputSchema = z.object({ owner: HookOwnerSchema }).strict();
export const HookDotAgentsProjectInputSchema = z.object({ projectId: z.uuid() }).strict();
export const HookDotAgentsFileSchema = z.object({ name: z.string(), path: z.string(), yaml: z.string() });
export const HookDotAgentsFileListSchema = z.object({ files: z.array(HookDotAgentsFileSchema) });
export const HookDotAgentsImportResultSchema = z.object({
  imported: z.number().int().nonnegative(),
  created: z.number().int().nonnegative(),
  diagnostics: z.array(z.object({ name: z.string(), error: z.string() })),
});
export const HookDotAgentsWriteInputSchema = z
  .object({
    projectId: z.uuid(),
    name: z.string().min(1).max(160),
    yaml: z.string().min(1).max(1_000_000),
    expectedYaml: z.string().min(1).max(1_000_000).optional(),
  })
  .strict();

const HookActionResponseSchema = z.object({
  id: z.uuid(),
  enabled: z.boolean(),
  order: z.number(),
  parallel: z.boolean().default(false),
  config: HookActionConfigSchema,
  failurePolicy: ActionFailurePolicySchema,
});
export const HookDefinitionResponseSchema = z.object({
  id: z.uuid(),
  ownerType: z.enum(['user', 'project', 'agent']),
  ownerId: z.uuid(),
  event: HookEventNameSchema,
  resolution: z.enum(['override', 'compose']),
  enabled: z.boolean(),
  order: z.number(),
  condition: HookConditionSchema.nullable(),
  decisionPrelude: HookDecisionPreludeSchema.nullable().optional(),
  revision: z.number(),
  actions: z.array(HookActionResponseSchema),
});
export const HookDefinitionListSchema = z.array(HookDefinitionResponseSchema);
export const HookValidationResponseSchema = z.object({
  valid: z.boolean(),
  diagnostics: z.array(z.object({ path: z.string(), code: z.string() })),
});
export const HookPreviewResponseSchema = z.object({
  event: HookEventNameSchema,
  revision: z.string(),
  resolution: z.object({
    mode: z.enum(['override', 'compose', 'mixed', 'empty']),
    winnerId: z.string().nullable(),
    disabled: z.boolean(),
  }),
  definitions: z.array(z.unknown()),
  evaluations: z.array(z.unknown()),
});
export const HookExecutionPageSchema = z.object({
  items: z.array(z.record(z.string(), z.unknown())),
  nextCursor: z.string().nullable(),
});
export const HookMigrationDiagnosticsSchema = z.array(
  z.object({
    source: z.string(),
    status: z.string(),
    diagnostic: z.string().nullable(),
  }),
);

export type HookDefinitionDraft = z.infer<typeof HookDefinitionDraftSchema>;
