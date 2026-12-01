import { z } from 'zod';

export const QueryToolByIdInput = z.string();
export const QueryToolGroupBySlugInput = z.string();

export const ToolResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
    description: z.string().min(1),
    source: z.string().min(1),
    parametersSchema: z.record(z.string(), z.any()).nullable().optional(),
    isActive: z.boolean().optional(),
    version: z.string().nullable().optional(),
    kind: z.enum(['builtin', 'custom']).optional(),
    projectId: z.string().nullable().optional(),
    ref: z.string().nullable().optional(),
    runtimeName: z.string().nullable().optional(),
    executorType: z.enum(['http', 'mcp', 'composition', 'script']).nullable().optional(),
    executor: z.record(z.string(), z.unknown()).nullable().optional(),
    outputSchema: z.record(z.string(), z.unknown()).nullable().optional(),
    status: z.string().optional(),
    digest: z.string().nullable().optional(),
    permissionManifest: z.record(z.string(), z.unknown()).nullable().optional(),
    compatibility: z.record(z.string(), z.unknown()).nullable().optional(),
    origin: z.record(z.string(), z.unknown()).nullable().optional(),
    groupId: z.string().nullable().optional(),
    group: z
      .object({
        id: z.uuid(),
        name: z.string(),
        slug: z.string(),
        icon: z.string().nullable(),
      })
      .nullable()
      .optional(),
  })
  .loose();

export const ToolListResponseSchema = ToolResponseSchema.array();
export const ToolGroupResponseSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().min(1),
  icon: z.string().nullable(),
  tools: ToolResponseSchema.array(),
});

export const ToolGroupListResponseSchema = ToolGroupResponseSchema.array();

export type ToolResponse = z.infer<typeof ToolResponseSchema>;
export type ToolGroupResponse = z.infer<typeof ToolGroupResponseSchema>;

// Reconstructed contracts: scoped tools and official packs.
export const ListScopedToolsInputSchema = z.any();
export const InstallOfficialToolInputSchema = z.any();
export const InstallOfficialToolPackInputSchema = z.any();
export const RestoreDefaultToolsInputSchema = z.any();
export const SaveDeclarativeToolInputSchema = z.any();
export const SaveToolPackInputSchema = z.any();
export const DeleteScopedToolInputSchema = z.any();
export const DeleteToolPackInputSchema = z.any();
export const UninstallToolPackInputSchema = z.any();
