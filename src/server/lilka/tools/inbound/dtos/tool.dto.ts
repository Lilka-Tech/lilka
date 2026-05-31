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
