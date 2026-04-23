import { z } from 'zod';

export class ToolDtoHelper {
  static QueryToolByIdInput = z.string();
}

export type QueryToolByIdInput = z.infer<typeof ToolDtoHelper.QueryToolByIdInput>;

export const QueryToolByIdInput = ToolDtoHelper.QueryToolByIdInput;

export type ToolParametersSchema = Record<string, unknown>;

export type ToolDefinition = {
  name: string;
  description: string;
  group: string;
  parametersSchema: ToolParametersSchema;
  // biome-ignore lint/suspicious/noExplicitAny: Runtime-validated via JSONSchema
  execute?: (args: any) => Promise<unknown>;
};

export const ToolQueryFilterSchema = z.object({
  name: z.string().optional(),
  groupId: z.string().optional(),
});
export type ToolQueryFilter = z.infer<typeof ToolQueryFilterSchema>;

export type ToolSearchResult = {
  name: string;
  description: string;
  parameters?: ToolParametersSchema;
};

export const WORKSPACE_TOOL_GROUP = 'workspace';
