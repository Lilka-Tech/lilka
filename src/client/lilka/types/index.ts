export type { PanelType } from './panel';

export interface ChatMessage {
  role: 'user' | 'assistant' | 'agency';
  content: string;
  timestamp?: Date;
}

export interface ChatMessageWithChunks extends ChatMessage {
  isError?: boolean;
  reasoning?: string;
  isReasoning?: boolean;
  toolCalls?: ToolCallState[];
  subagents?: Map<string, SubagentState>;
  parts?: MessagePart[];
  agentName?: string;
  agentInput?: string;
  stepKey?: string;
}

export interface SubagentDialogueEntry {
  questionId: string;
  question: string;
  context?: string;
  answer?: string;
  status: 'pending' | 'answered';
}

export interface SubagentState {
  id: string;
  depth: number;
  role: string;
  text: string;
  status: 'running' | 'done' | 'error';
  /** Tool calls the subagent made (rendered inline in the subagent view). */
  toolCalls?: ToolCallState[];
  /** ask_parent question/answer round-trips with the parent agent. */
  dialogue?: SubagentDialogueEntry[];
}

export interface ToolCallStateChild {
  id: string;
  name: string;
  input: string;
  out?: string;
  status?: 'running' | 'done' | 'error';
  errorMessage?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ToolCallState {
  startedAt?: string;
  completedAt?: string;
  resultStatus?: 'running' | 'done' | 'error' | 'denied';
  id?: string;
  toolName: string;
  args?: unknown;
  result?: unknown;
  status: 'calling' | 'done';
  /** Nested tool calls made by code mode inside this call. */
  children?: ToolCallStateChild[];
  /** Console output captured from code mode. */
  logs?: string[];
}

export type MessagePart =
  | { type: 'reasoning'; text: string; isActive: boolean }
  | { type: 'tool-call'; toolCall: ToolCallState }
  | { type: 'text'; text: string }
  | { type: 'a2ui'; messages: Record<string, unknown>[]; errors: string[] }
  | {
      type: 'activity';
      activity:
        | import('../utils/cognitive-operation-activity').CognitiveOperationActivity
        | import('../utils/action-surface-activity').ActionSurfaceActivity
        | {
            id: string;
            kind: 'context-compaction';
            status: 'running' | 'done' | 'error';
            scope: 'preflight' | 'mid-generation';
            iteration: number;
            estimatedInputTokens?: number;
            safeInputTokens?: number;
            summary?: string;
            fallbackUsed?: boolean;
            error?: string;
          };
    }
  | { type: 'subagents'; subagents: Map<string, SubagentState> };
