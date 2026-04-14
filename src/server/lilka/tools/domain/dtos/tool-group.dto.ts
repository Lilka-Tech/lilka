import { z } from 'zod';
import { ToolDtoHelper } from './tool.dto';

export class ToolGroupDtoHelper {
  static ToolGroupSchema = z.object({
    id: z.uuid(),
    name: z.string().min(1),
    slug: z.string().min(1),
    description: z.string().min(1),
    icon: z.string().nullable(),
    tools: z.array(ToolDtoHelper.ToolSchema),
  });

  static QueryToolGroupsOutput = z.array(ToolGroupDtoHelper.ToolGroupSchema);

  static QueryToolGroupBySlugInput = z.string();
  static QueryToolGroupBySlugOutput = ToolGroupDtoHelper.ToolGroupSchema.nullable();
}

export type ToolGroupDto = z.infer<typeof ToolGroupDtoHelper.ToolGroupSchema>;
export type QueryToolGroupsOutput = z.infer<typeof ToolGroupDtoHelper.QueryToolGroupsOutput>;
export type QueryToolGroupBySlugInput = z.infer<
  typeof ToolGroupDtoHelper.QueryToolGroupBySlugInput
>;
export type QueryToolGroupBySlugOutput = z.infer<
  typeof ToolGroupDtoHelper.QueryToolGroupBySlugOutput
>;


// tRPC re-exports: expose Helper members as top-level consts
export const QueryToolGroupBySlugInput = ToolGroupDtoHelper.QueryToolGroupBySlugInput;
export const QueryToolGroupBySlugOutput = ToolGroupDtoHelper.QueryToolGroupBySlugOutput;
export const QueryToolGroupsOutput = ToolGroupDtoHelper.QueryToolGroupsOutput;
export const ToolGroupSchema = ToolGroupDtoHelper.ToolGroupSchema;
