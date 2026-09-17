import { z } from 'zod';
import { GuideBindingModeSchema, GuideKindSchema, GuideLoadingSchema, GuideMatchersSchema, GuideSourceTypeSchema } from '../domain/guide.types';

export const GuideResponseSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  name: z.string(),
  description: z.string(),
  kind: GuideKindSchema,
  sourceType: GuideSourceTypeSchema,
  sourcePath: z.string().nullable(),
  managedContent: z.string().nullable(),
  loading: GuideLoadingSchema,
  matchers: GuideMatchersSchema,
  isPublic: z.boolean(),
  isActive: z.boolean(),
  isProtected: z.boolean(),
  contentHash: z.string(),
  version: z.number().int(),
  estimatedTokens: z.number().int(),
  available: z.boolean(),
  bindings: z.array(z.object({ id: z.uuid(), agentId: z.uuid(), mode: GuideBindingModeSchema })),
  revisions: z.array(
    z.object({
      version: z.number().int(),
      contentHash: z.string(),
      snapshot: z
        .object({
          name: z.string(),
          description: z.string(),
          kind: GuideKindSchema,
          sourceType: GuideSourceTypeSchema,
          sourcePath: z.string().nullable(),
          loading: GuideLoadingSchema,
          matchers: GuideMatchersSchema,
          isPublic: z.boolean(),
          isActive: z.boolean(),
          bindings: z.array(z.object({ agentId: z.uuid(), mode: GuideBindingModeSchema })),
        })
        .nullable(),
      createdAt: z.string(),
    }),
  ),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const GuideListSchema = z.array(GuideResponseSchema);
export const GuideProjectInputSchema = z.object({ projectId: z.uuid() });
export const GuideCreateSchema = z.object({
  projectId: z.uuid(),
  name: z.string().trim().min(1).max(200),
  description: z.string().max(20_000).default(''),
  kind: GuideKindSchema,
  sourceType: GuideSourceTypeSchema,
  sourcePath: z.string().trim().max(1000).nullable().optional(),
  managedContent: z.string().max(500_000).nullable().optional(),
  loading: GuideLoadingSchema.default('on-demand'),
  matchers: GuideMatchersSchema.optional(),
  isPublic: z.boolean().default(true),
  isActive: z.boolean().default(true),
});
export const GuideUpdateSchema = GuideCreateSchema.partial().extend({ id: z.uuid(), projectId: z.uuid() });
export const GuideDeleteSchema = z.object({ id: z.uuid(), projectId: z.uuid() });
export const GuideBindingInputSchema = z.object({ projectId: z.uuid(), guideId: z.uuid(), agentId: z.uuid(), mode: GuideBindingModeSchema });
export const GuideUnbindInputSchema = z.object({ projectId: z.uuid(), guideId: z.uuid(), agentId: z.uuid() });
export const GuideMutationResultSchema = z.object({ success: z.boolean() });

export type GuideCreateInput = z.infer<typeof GuideCreateSchema>;
export type GuideUpdateInput = z.infer<typeof GuideUpdateSchema>;
