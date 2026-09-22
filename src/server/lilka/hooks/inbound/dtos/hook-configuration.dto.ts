import { z } from "zod";
import {
	ActionFailurePolicySchema,
	HookActionConfigSchema,
	HookConditionSchema,
	HookEventSchema,
	HookOwnerSchema,
} from "@/server/shared/hooks";

export const HookActionDraftSchema = z
	.object({
		config: HookActionConfigSchema,
		failurePolicy: ActionFailurePolicySchema,
	})
	.strict();
export const HookDefinitionDraftSchema = z
	.object({
		owner: HookOwnerSchema,
		event: HookEventSchema,
		resolution: z.enum(["override", "compose"]),
		enabled: z.boolean(),
		order: z.number().int(),
		condition: HookConditionSchema.nullable(),
		actions: z.array(HookActionDraftSchema).max(128),
	})
	.strict();
export const HookActorSchema = z.object({ userId: z.uuid() }).strict();
export const HookMutationInputSchema = z
	.object({
		actor: HookActorSchema,
		id: z.uuid().optional(),
		draft: HookDefinitionDraftSchema,
		expectedRevision: z.number().int().positive().optional(),
	})
	.strict();
export const HookIdInputSchema = z
	.object({
		actor: HookActorSchema,
		id: z.uuid(),
		expectedRevision: z.number().int().positive().optional(),
	})
	.strict();
export const HookOwnerInputSchema = z
	.object({ actor: HookActorSchema, owner: HookOwnerSchema })
	.strict();
export const HookPreviewInputSchema = z
	.object({
		actor: HookActorSchema,
		owners: z.object({ user: z.uuid(), project: z.uuid(), agent: z.uuid() }),
		event: HookEventSchema,
		metadata: z.record(z.string(), z.unknown()).default({}),
	})
	.strict();
export const HookExecutionInputSchema = z
	.object({
		actor: HookActorSchema,
		projectId: z.uuid(),
		cursor: z.string().regex(/^\d+$/).optional(),
		limit: z.number().int().min(1).max(100).default(50),
	})
	.strict();
export const HookMigrationDiagnosticsInputSchema = z
	.object({ actor: HookActorSchema, owner: HookOwnerSchema })
	.strict();

const HookActionResponseSchema = z.object({
	id: z.uuid(),
	enabled: z.boolean(),
	order: z.number(),
	config: HookActionConfigSchema,
	failurePolicy: ActionFailurePolicySchema,
});
export const HookDefinitionResponseSchema = z.object({
	id: z.uuid(),
	ownerType: z.enum(["user", "project", "agent"]),
	ownerId: z.uuid(),
	boundary: z.string(),
	phase: z.string(),
	resolution: z.enum(["override", "compose"]),
	enabled: z.boolean(),
	order: z.number(),
	condition: HookConditionSchema.nullable(),
	revision: z.number(),
	actions: z.array(HookActionResponseSchema),
});
export const HookDefinitionListSchema = z.array(HookDefinitionResponseSchema);
export const HookValidationResponseSchema = z.object({
	valid: z.boolean(),
	diagnostics: z.array(z.object({ path: z.string(), code: z.string() })),
});
export const HookPreviewResponseSchema = z.object({
	event: HookEventSchema,
	revision: z.string(),
	resolution: z.object({
		mode: z.enum(["override", "compose", "empty"]),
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
