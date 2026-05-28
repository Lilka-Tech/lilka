import { z } from 'zod';
import { HttpMethod } from '@/server/shared/enums/system/http-method.enum';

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
  execute?: (args: any, abortSignal?: AbortSignal) => Promise<unknown>;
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
export const MCP_TOOL_GROUP = 'mcp';
export const SKILL_TOOL_GROUP = 'skills';

export type HttpFetchMethod = HttpMethod;

export const HttpFetchOptionsSchema = z.object({
  url: z.string(),
  method: z.nativeEnum(HttpMethod).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional(),
  timeoutMs: z.number().optional(),
});
export type HttpFetchOptions = z.infer<typeof HttpFetchOptionsSchema>;

export const HttpFetchResponseSchema = z.object({
  status: z.number(),
  body: z.string(),
});
export type HttpFetchResponse = z.infer<typeof HttpFetchResponseSchema>;
