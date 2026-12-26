import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { SubagentDiscoveryContext } from '@/server/shared/types/message-generation.type';
import type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';
import type { DotAgentsActor } from '@/shared/dotagents-sdk';

export type { CustomToolResolution } from '@/server/shared/types/custom-tool-resolution';

import { z } from 'zod';
import { HttpMethod } from '@/server/shared/enums/system/http-method.enum';

export type { ToolParametersSchema } from '@/server/shared/types/tool-parameters-schema';

export type ToolDbSource = 'internal' | 'instruction';

export type ToolExecuteIn = 'registry' | 'discovery' | 'subagent';

export type HttpToolAuthBinding = {
  /** Stable vault/configuration reference. It is safe to export; its resolved value is not. */
  ref: string;
  target: {
    kind: 'header';
    name: string;
    scheme?: 'raw' | 'bearer';
  };
};

export type HttpToolBinding = {
  version: 1;
  auth?: HttpToolAuthBinding[];
};

/**
 * Subagent runtime captured for the current turn. Bridge tools reach it through
 * `context.lilka.subagents`; it is trusted server state, never model input.
 */
export type SubagentToolScope = {
  /** In-process delegation surface (spawn/ask/submit/message) for this turn. */
  discovery?: SubagentDiscoveryContext;
  currentDepth?: number;
  maxDepth?: number;
  role?: 'team-leader' | 'worker';
  /** True when the conversation running the turn is itself a persisted subagent. */
  hasParentConversation?: boolean;
  generationRunId?: string | null;
};

/**
 * Code-mode surface captured for the current turn. `dispatch` runs one
 * authorized tool call from inside model-written code; the parent call id lets
 * nested calls be attached to the tool call that started the code execution.
 */
export type CodeModeToolScope = {
  dispatch?: (name: string, args: Record<string, unknown>, abortSignal?: AbortSignal) => Promise<unknown>;
  listTools?: () => Promise<string[]>;
  parentToolCallId?: string;
};

/** Trusted server context; never populated from model arguments. Missing project denotes an administrative call. */
export type ToolExecutionScope = {
  projectId?: string | null;
  agentId?: string | null;
  agentName?: string | null;
  conversationId?: string | null;
  taskId?: string | null;
  runId?: string | null;
  memoryPrincipal?: string | null;
  activeModel?: AiModelConfig | null;
  supportModel?: AiModelConfig | null;
  agentModels?: import('@/shared/models/capability-defaults.schema').AgentCapabilityModelsConfig | null;
  actor?: DotAgentsActor | null;
  /** Static fallback workspace root captured for the turn (e.g., checkout/worktree). */
  workspacePath?: string | null;
  /** Dynamic workspace root resolver evaluated per tool call so mid-turn branch switches apply immediately. */
  resolveWorkspaceRoot?: () => Promise<string | null>;
  subagent?: SubagentToolScope;
  codeMode?: CodeModeToolScope;
};

export type ToolDefinition = {
  name: string;
  description: string;
  /** Optional curated tags used by tool discovery search. */
  tags?: string[];
  /** Optional alternative names/aliases matched with high priority in tool search. */
  aliases?: string[];
  /** Explicit effect declaration. Read-only consumers must reject absent values. */
  readOnly?: boolean;
  /** The code-defined description before any user edits. Set by ToolMetadataSyncSeed. */
  originalDescription?: string;
  group: string;
  parametersSchema: ToolParametersSchema;
  // biome-ignore lint/suspicious/noExplicitAny: Runtime-validated via JSONSchema
  execute?: (args: any, abortSignal?: AbortSignal, scope?: ToolExecutionScope) => Promise<unknown>;
  /** When false, ToolMetadataSyncSeed skips persisting this tool. Default: true. */
  persist?: boolean;
  /** Postgres `source` column on first create. Default: internal. */
  dbSource?: ToolDbSource;
  /** Where runtime execution is handled when execute is absent. */
  executeIn?: ToolExecuteIn;
  /** Registered from the project's DotAgents files instead of a native provider. */
  dotAgentsManaged?: boolean;
  /** Exposed to the model directly instead of through the execute_tools proxy (needed for streaming tools). */
  directExpose?: boolean;
  /** The executor can return an AsyncIterable of preliminary results followed by the terminal value. */
  streaming?: boolean;
  /** Declarative HTTP metadata. Contains reference names only, never resolved credentials. */
  httpBinding?: HttpToolBinding;
  /** Optional conversion for multimodal tool results (e.g. images). Passed to AI SDK tool(). */
  // biome-ignore lint/suspicious/noExplicitAny: AI SDK generic
  toModelOutput?: (options: { toolCallId: string; input: any; output: any }) => unknown;
};

export const ToolQueryFilterSchema = z.object({
  name: z.string().optional(),
  groupId: z.string().optional(),
});
export type ToolQueryFilter = z.infer<typeof ToolQueryFilterSchema>;

export type ToolSearchFormat = 'summary' | 'typescript' | 'json_schema';

export type ToolSearchResult = {
  name: string;
  description: string;
  group?: string;
  requiredArguments?: string[];
  parameters?: ToolParametersSchema;
  /** Compact TypeScript call signature emitted when format='typescript'. */
  signature?: string;
};

export type ToolGroupSummary = {
  group: string;
  description: string;
  toolCount: number;
  tools: string[];
};

export const WORKSPACE_TOOL_GROUP = 'workspace';
export const HARNESS_CONTROL_TOOL_GROUP = 'harness-control';
export const MCP_TOOL_GROUP = 'mcp';
export const SKILL_TOOL_GROUP = 'skills';
export const WORK_BROWSER_TOOL_GROUP = 'work_browser';

export type HttpFetchMethod = HttpMethod;

export const HttpFetchOptionsSchema = z.object({
  url: z.string(),
  method: z.enum(HttpMethod).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional(),
  timeoutMs: z.number().optional(),
  /** Reject private/loopback destinations and re-validate every redirect hop. */
  assertPublicDestination: z.boolean().optional(),
});
export type HttpFetchOptions = z.infer<typeof HttpFetchOptionsSchema>;

export const HttpFetchResponseSchema = z.object({
  status: z.number(),
  body: z.string(),
});
export type HttpFetchResponse = z.infer<typeof HttpFetchResponseSchema>;
