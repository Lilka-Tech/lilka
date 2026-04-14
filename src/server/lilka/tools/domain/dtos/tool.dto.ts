import { z } from 'zod';

export class ToolDtoHelper {
  static ToolSchema = z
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

  static QueryToolsOutput = z.array(ToolDtoHelper.ToolSchema);

  static QueryToolByIdInput = z.string();
  static QueryToolByIdOutput = ToolDtoHelper.ToolSchema.nullable();
}

export type ToolDto = z.infer<typeof ToolDtoHelper.ToolSchema>;
export type QueryToolsOutput = z.infer<typeof ToolDtoHelper.QueryToolsOutput>;
export type QueryToolByIdInput = z.infer<typeof ToolDtoHelper.QueryToolByIdInput>;
export type QueryToolByIdOutput = z.infer<typeof ToolDtoHelper.QueryToolByIdOutput>;


// tRPC re-exports: expose Helper members as top-level consts
export const QueryToolByIdInput = ToolDtoHelper.QueryToolByIdInput;
export const QueryToolByIdOutput = ToolDtoHelper.QueryToolByIdOutput;
export const QueryToolsOutput = ToolDtoHelper.QueryToolsOutput;
export const ToolSchema = ToolDtoHelper.ToolSchema;
