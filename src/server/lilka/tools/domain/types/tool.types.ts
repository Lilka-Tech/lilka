import { z } from 'zod';
import { HttpMethod } from '@/server/shared/enums/system/http-method.enum';

export type ToolParametersSchema = Record<string, unknown>;

export type ToolDbSource = 'internal' | 'instruction';

export type ToolExecuteIn = 'registry' | 'discovery' | 'subagent';

export type CustomToolResolution = {
  ref?: string;
  runtimeName?: string;
  version?: string;
  digest?: string;
  available: boolean;
  status: string;
  reasonCode: string;
  reason: string;
  delivery?: 'direct' | 'discovery' | 'mcp';
};

export type ToolDefinition = {
  name: string;
  description: string;
  /** Explicit effect declaration. Read-only consumers must reject absent values. */
  readOnly?: boolean;
  /** The code-defined description before any user edits. Set by ToolMetadataSyncSeed. */
  originalDescription?: string;
  group: string;
  parametersSchema: ToolParametersSchema;
  // biome-ignore lint/suspicious/noExplicitAny: Runtime-validated via JSONSchema
  execute?: (args: any, abortSignal?: AbortSignal) => Promise<unknown>;
  /** When false, ToolMetadataSyncSeed skips persisting this tool. Default: true. */
  persist?: boolean;
  /** Postgres `source` column on first create. Default: internal. */
  dbSource?: ToolDbSource;
  /** Where runtime execution is handled when execute is absent. */
  executeIn?: ToolExecuteIn;
  /** Optional conversion for multimodal tool results (e.g. images). Passed to AI SDK tool(). */
  // biome-ignore lint/suspicious/noExplicitAny: AI SDK generic
  toModelOutput?: (options: { toolCallId: string; input: any; output: any }) => unknown;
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
export const COMPUTER_USE_TOOL_GROUP = 'computer_use';

export type HttpFetchMethod = HttpMethod;

export const HttpFetchOptionsSchema = z.object({
  url: z.string(),
  method: z.enum(HttpMethod).optional(),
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
