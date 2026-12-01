import { z } from 'zod';
import { ToolArtifactV1Schema, ToolPackArtifactV1Schema } from '@/server/shared/schemas/custom-tool.schema';

export const CustomToolProjectInputSchema = z.object({ projectId: z.uuid().nullable() });
export const SaveCustomToolInputSchema = z.object({
  projectId: z.uuid().nullable(),
  artifact: ToolArtifactV1Schema,
  approve: z.boolean().default(false),
});
export const SaveCustomToolPackInputSchema = z.object({
  projectId: z.uuid().nullable(),
  artifact: ToolPackArtifactV1Schema,
});
export const CustomToolSecretInputSchema = z.object({
  projectId: z.uuid().nullable(),
  toolRef: z.string().min(1),
  name: z.string().min(1),
  value: z.string(),
});
export const RemoveCustomToolSecretInputSchema = CustomToolSecretInputSchema.omit({ value: true });
export const CustomToolSecretStatusInputSchema = RemoveCustomToolSecretInputSchema.omit({ name: true });
export const BindCustomToolMcpInputSchema = z.object({
  projectId: z.uuid().nullable(),
  toolRef: z.string().min(1),
  requirementRef: z.string().min(1),
  mcpId: z.uuid(),
});
export const DeleteCustomToolInputSchema = z.object({
  projectId: z.uuid().nullable(),
  toolRef: z.string().min(1),
  force: z.boolean().default(false),
});
export const TestCustomToolInputSchema = z.object({
  projectId: z.uuid().nullable(),
  toolRef: z.string().min(1),
  input: z.record(z.string(), z.unknown()).default({}),
});
export const CustomToolTraceInputSchema = z.object({
  projectId: z.uuid().nullable(),
  toolRef: z.string().min(1),
  limit: z.number().int().min(1).max(200).default(50),
});
export const CustomToolRefInputSchema = z.object({
  projectId: z.uuid().nullable(),
  toolRef: z.string().min(1),
});
export const SetCustomToolEnabledInputSchema = CustomToolRefInputSchema.extend({
  enabled: z.boolean(),
});
export const ApplyCustomToolRevocationsInputSchema = z.object({
  revocations: z
    .array(
      z.object({
        listingVersionId: z.string().min(1),
        artifactRef: z.string().min(1),
        version: z.string().min(1),
        digest: z.string().regex(/^[a-f0-9]{64}$/i),
        reason: z.string().min(1).max(2000),
      }),
    )
    .max(10_000),
});
export const DeleteCustomToolPackInputSchema = z.object({
  projectId: z.uuid().nullable(),
  packRef: z.string().min(1),
  force: z.boolean().default(false),
});
