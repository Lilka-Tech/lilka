import { z } from 'zod';
import { ToolSchema } from './tool.dtos';

export const ToolGroupSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().min(1),
  icon: z.string().nullable(),
  tools: z.array(ToolSchema),
});

export type ToolGroupDto = z.infer<typeof ToolGroupSchema>;

export const QueryToolGroupsOutput = z.array(ToolGroupSchema);

export const QueryToolGroupBySlugInput = z.string();
export const QueryToolGroupBySlugOutput = ToolGroupSchema.nullable();
