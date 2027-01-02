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
    if (usesDecision(draft.condition))
      context.addIssue({
        code: 'custom',
        path: ['condition'],
        message: 'HOOK_DECISION_CONDITIONS_UNSUPPORTED',
      });
    draft.actions.forEach((action, index) => {
      if (usesDecision(action.config.condition))
        context.addIssue({
          code: 'custom',
          path: ['actions', index, 'config', 'condition'],
          message: 'HOOK_DECISION_CONDITIONS_UNSUPPORTED',
        });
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
export const HookDotAgentsFileSchema = z.object({
  name: z.string(),
  path: z.string(),
  yaml: z.string(),
});
export const HookDotAgentsFileListSchema = z.object({
  files: z.array(HookDotAgentsFileSchema),
});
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

export const DotAgentsHookScopeSchema = z.enum(['user', 'project']);
export const DotAgentsHookLinkKindSchema = z.enum(['reexport', 'extended', 'local']);

export const ScopedDotAgentsHookSchema = z.object({
  slug: z.string(),
  packSlug: z.string().nullable().optional(),
  event: HookEventNameSchema,
  ref: z.string(),
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable(),
  scopeRoot: z.string(),
  relativePath: z.string(),
  absolutePath: z.string(),
  overridesGlobal: z.boolean(),
  overriddenByProject: z.boolean(),
  linkKind: DotAgentsHookLinkKindSchema,
  linkedFrom: z.string().nullable(),
  definition: z.record(z.string(), z.unknown()),
  source: z.string(),
});

export const ScopedDotAgentsHookPackSchema = z.object({
  slug: z.string(),
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable(),
  scopeRoot: z.string(),
  relativePath: z.string(),
  absolutePath: z.string(),
  overridesGlobal: z.boolean(),
  overriddenByProject: z.boolean(),
  linkKind: DotAgentsHookLinkKindSchema,
  linkedFrom: z.string().nullable(),
  definition: z.record(z.string(), z.unknown()),
  source: z.string(),
  hooks: z.array(ScopedDotAgentsHookSchema),
});

export const ScopedDotAgentsHookPacksSchema = z.object({
  packs: z.array(ScopedDotAgentsHookPackSchema),
  events: z.array(HookEventNameSchema),
});

export const OfficialHookPreviewSchema = z.object({
  slug: z.string(),
  name: z.string(),
  event: HookEventNameSchema,
  description: z.string(),
  enabled: z.boolean(),
});

export const OfficialHookPackSummarySchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  publisher: z.string(),
  tags: z.array(z.string()),
  publishedAt: z.string(),
  hooks: z.array(OfficialHookPreviewSchema),
  installedInUser: z.boolean(),
  installedInProject: z.boolean(),
});

export const OfficialHookPackListSchema = z.array(OfficialHookPackSummarySchema);

export const InstallOfficialHookPackInputSchema = z.object({
  packSlug: z.string().min(1).max(96),
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  agentName: z.string().trim().min(1).max(200).optional(),
});

export const InstallOfficialHookPackOutputSchema = z.object({
  pack: ScopedDotAgentsHookPackSchema,
  boundAgent: z.string().nullable(),
});

export const ScopedDotAgentsHooksSchema = z.object({
  hooks: z.array(ScopedDotAgentsHookSchema),
  events: z.array(HookEventNameSchema),
});

export const ListDotAgentsTsHooksInputSchema = z.object({
  projectId: z.string().nullable().optional(),
});
export const CreateDotAgentsHookPackInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  packSlug: z.string().min(1).max(96),
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(1000).optional(),
});
export const SaveDotAgentsHookPackSourceInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  packSlug: z.string().min(1).max(96),
  source: z.string().min(1),
});
export const SaveDotAgentsPackHookInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  packSlug: z.string().min(1).max(96),
  slug: z.string().min(1).max(96),
  source: z.string().min(1),
});
export const SetDotAgentsPackHookEnabledInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  packSlug: z.string().min(1).max(96),
  slug: z.string().min(1).max(96),
  enabled: z.boolean(),
});
export const DeleteDotAgentsPackHookInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  packSlug: z.string().min(1).max(96),
  slug: z.string().min(1).max(96),
});
export const LinkGlobalHookPackInputSchema = z.object({
  projectId: z.string().min(1),
  packSlug: z.string().min(1).max(96),
});
export const DeleteDotAgentsHookPackInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  packSlug: z.string().min(1).max(96),
});
export const SaveDotAgentsTsHookInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  event: HookEventNameSchema,
  slug: z.string().min(1).max(96),
  source: z.string().min(1),
});
export const LinkGlobalHookInputSchema = z.object({
  projectId: z.string().min(1),
  event: HookEventNameSchema,
  globalHookSlug: z.string().min(1).max(96),
  localSlug: z.string().min(1).max(96).optional(),
});
export const CloneAllGlobalHooksInputSchema = z.object({
  projectId: z.string().min(1),
  overwriteExisting: z.boolean().optional(),
});
export const CloneAllGlobalHooksResultSchema = z.object({
  packs: z.number().int().nonnegative(),
  files: z.number().int().nonnegative(),
});
export const DeleteDotAgentsTsHookInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  event: HookEventNameSchema,
  slug: z.string().min(1).max(96),
});
export const AgentDotAgentsBindingsInputSchema = z.object({
  projectId: z.string().nullable().optional(),
  agentName: z.string().min(1).max(200),
});
export const AgentDotAgentsBindingsSchema = z.object({
  agentSlug: z.string(),
  agentPath: z.string(),
  scope: DotAgentsHookScopeSchema,
  supportModel: z.string().nullable(),
  hookPack: z.string().nullable(),
  tools: z.array(z.string()),
  hooks: z.record(z.string(), z.string().nullable()),
});
export const DotAgentsHookModelsConfigSchema = z.object({
  model: z.string().trim().max(200).nullable().optional(),
  support: z.string().trim().max(200).nullable().optional(),
  decisions: z.string().trim().max(200).nullable().optional(),
  embeddings: z.string().trim().max(200).nullable().optional(),
  transcription: z.string().trim().max(200).nullable().optional(),
  image: z.string().trim().max(200).nullable().optional(),
  vision: z.string().trim().max(200).nullable().optional(),
  audio: z.string().trim().max(200).nullable().optional(),
  audioInput: z.string().trim().max(200).nullable().optional(),
  video: z.string().trim().max(200).nullable().optional(),
  videoInput: z.string().trim().max(200).nullable().optional(),
});

export const UpdateDotAgentsHookModelsInputSchema = z.object({
  scope: DotAgentsHookScopeSchema,
  projectId: z.string().nullable().optional(),
  packSlug: z.string().min(1).max(96),
  hookSlug: z.string().min(1).max(96).nullable().optional(),
  models: DotAgentsHookModelsConfigSchema,
});

export const SaveAgentDotAgentsBindingsInputSchema = z.object({
  projectId: z.string().nullable().optional(),
  agentName: z.string().min(1).max(200),
  tools: z.array(z.string()).optional(),
  hookPack: z.string().nullable().optional(),
  hooks: z.partialRecord(HookEventNameSchema, z.string().min(1).nullable()).optional(),
  supportModel: z.string().nullable().optional(),
});

export const ScopedMemoryHookEntrySchema = z.object({
  id: z.string(),
  event: z.enum(['SessionStart', 'PreToolUse', 'PreCompact', 'Compact', 'SessionReset', 'Stop']),
  action: z.string(),
  enabled: z.boolean(),
  async: z.boolean(),
  scope: z.enum(['subproject', 'project', 'user']),
  projectId: z.string().nullable(),
  subprojectPath: z.string().nullable(),
  relativePath: z.string(),
  modelTier: z.string().nullable().optional(),
  when: z.string().nullable().optional(),
  matchTools: z.array(z.string()).optional(),
  targets: z.array(z.string()).optional(),
});

export const ScopedMemoryHooksListSchema = z.object({
  hooks: z.array(ScopedMemoryHookEntrySchema),
});

export type HookDefinitionDraft = z.infer<typeof HookDefinitionDraftSchema>;
