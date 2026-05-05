import { z } from 'zod';

export namespace MessagesDto {
  export const WorkspaceContext = z.object({
    currentPath: z.string().optional(),
  });

  export const StreamContentPart = z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), text: z.string() }),
    z.object({ type: z.literal('image'), attachmentId: z.string(), name: z.string(), mimeType: z.string(), size: z.number(), dataUrl: z.string().optional() }),
    z.object({
      type: z.literal('file'),
      attachmentId: z.string(),
      name: z.string(),
      mimeType: z.string(),
      size: z.number(),
      textPreview: z.string().optional(),
    }),
  ]);

  export const StreamInput = z.object({
    taskId: z.uuid(),
    userPrompt: z.string().min(1, 'User prompt must not be empty'),
    agentId: z.uuid(),
    content: z.array(StreamContentPart).optional(),
    context: WorkspaceContext.optional(),
  });

  export const UpdateMessageInput = z.object({
    messageId: z.string(),
    content: z.string(),
  });

  export const SubscriptionStreamInput = StreamInput;
}

export type StreamInput = z.infer<typeof MessagesDto.StreamInput> & { abortSignal?: AbortSignal };
export type UpdateMessageInput = z.infer<typeof MessagesDto.UpdateMessageInput>;
export type WorkspaceContext = z.infer<typeof MessagesDto.WorkspaceContext>;

export const SubscriptionStreamInput = MessagesDto.SubscriptionStreamInput;

export type ModelSnapshot = {
  id: string;
  name: string;
  inputModalities?: string[];
  provider?: {
    name?: string;
    apiKey?: string;
    baseUrl?: string;
    authFields?: Array<{
      target: 'header' | 'query' | 'body';
      name: string;
      value: string;
      prefix?: string;
    }>;
  };
};

export type ToolPermissionInput = {
  tool?: { name: string } | null;
};

export type McpPermissionInput = {
  mcp?: { name: string } | null;
};

export type ToolSetBuildOptions = {
  currentDepth?: number;
  maxDepth?: number;
  subagentToolNames?: string[];
  mcpPermissions?: McpPermissionInput[];
  abortSignal?: AbortSignal;
};

export type AgentSnapshot = {
  id: string;
  name: string;
  systemPrompt: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  toolPermissions?: ToolPermissionInput[];
  mcpPermissions?: McpPermissionInput[];
  skills?: SkillSnapshotSummary[];
  model?: ModelSnapshot;
};

export type CommandSnapshot = {
  id: string;
  name: string;
  description: string;
  inputTemplate?: string | null;
  agentId?: string | null;
};

export type SkillSnapshotSummary = {
  id: string;
  name: string;
  description: string;
};

export type SkillSnapshot = SkillSnapshotSummary & {
  files?: Array<{
    id: string;
    path: string;
    content: string;
  }>;
};

export type TaskSnapshot = {
  id: string;
  commandId?: string | null;
};

export type UserSettingsSnapshot = {
  id: string;
  defaultTemperature: number;
  defaultMaxTokens?: number;
  defaultTopP?: number;
  defaultPresencePenalty?: number;
  defaultFrequencyPenalty?: number;
  defaultTimeout: number;
};

// --- Message content and parsing ---
export type MessageContentPart = { type: string } & Record<string, unknown>;
export type MessageProviderOptions = Record<string, unknown>;

export type ParsedUserPrompt =
  | { type: 'text'; text: string }
  | { type: 'file'; mediaType: string; url: string; dataUrl?: string; textPreview?: string; name?: string };

// --- Subagent execution ---
export type ExecuteSubagentParams = {
  parentAgent: AgentSnapshot;
  model: ModelSnapshot;
  prompt: string;
  systemPrompt: string;
  depth: number;
  abortSignal?: AbortSignal;
};

export type ExecuteTeamParams = {
  parentAgent: AgentSnapshot;
  model: ModelSnapshot;
  objective: string;
  suggestedTasks: string[];
  leaderSystemPrompt: string;
  depth: number;
  abortSignal?: AbortSignal;
};

export type SubagentToolCallArgs = {
  prompt?: string;
  systemPrompt?: string;
  objective?: string;
  suggestedTasks?: string[];
  leaderSystemPrompt?: string;
};

export const SUBAGENT_TOOL_NAMES = ['spawn_subagent', 'spawn_subagent_team'] as const;
export type SubagentToolName = (typeof SUBAGENT_TOOL_NAMES)[number];

// --- Stream events ---
export type SubagentStreamEvent =
  | { type: 'subagent-start'; subagentId: string; depth: number; role: string }
  | { type: 'subagent-text-delta'; subagentId: string; depth: number; text: string }
  | { type: 'subagent-tool-call'; subagentId: string; depth: number; toolName: string; args: unknown }
  | { type: 'subagent-done'; subagentId: string; depth: number; result: string }
  | { type: 'subagent-error'; subagentId: string; depth: number; error: string };

export type QualityGateResultEvent = {
  type: 'quality-gate-result';
  stepId: string;
  passed: boolean;
  feedback: string;
  attempt: number;
  maxRetries: number;
  returnToStepId?: string;
};

// --- Reasoning tags (module-level constants used by chunk handlers) ---
export const REASONING_OPEN_TAG = '<think>';
export const REASONING_CLOSE_TAG = '</think>';
export const REASONING_TAG_REGEX = new RegExp(`${REASONING_OPEN_TAG}[\\s\\S]*?${REASONING_CLOSE_TAG}`, 'g');

// --- Tool-call tags (heuristics for split-text-vs-toolcall in adapters) ---
export const TOOL_CALL_PREFIXES = ['TOOLCALL>', 'TOOL_CALL>', 'tool_call>', 'TOOL>', 'FUNCTIONCALL>', 'FUNCTION_CALL>', 'FC>', '【', '['] as const;
export const UNCLOSED_THINK_TAG = '<think';
const escapedPrefixes = TOOL_CALL_PREFIXES.map((p) => p.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&')).join('|');
export const TOOL_CALL_PREFIX_REGEX = new RegExp(`^(${escapedPrefixes})`);
export const UNCLOSED_THINK_REGEX = /<think[\s\S]*?$/;
