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

export interface SubagentState {
  id: string;
  depth: number;
  role: string;
  text: string;
  status: 'running' | 'done' | 'error';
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
}

export type MessagePart =
  | { type: 'reasoning'; text: string; isActive: boolean }
  | { type: 'tool-call'; toolCall: ToolCallState }
  | { type: 'text'; text: string }
  | {
      type: 'activity';
      activity: {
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
