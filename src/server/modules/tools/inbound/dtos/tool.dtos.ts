import { z } from 'zod';

export const ToolSchema = z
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

export type ToolDto = z.infer<typeof ToolSchema>;

export const QueryToolsOutput = z.array(ToolSchema);

export const QueryToolByIdInput = z.string();
export const QueryToolByIdOutput = ToolSchema.nullable();
