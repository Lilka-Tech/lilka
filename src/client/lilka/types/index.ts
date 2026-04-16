export type { PanelType } from './panel';

// Chat message types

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
}

// Streaming state types

export interface SubagentState {
  id: string;
  depth: number;
  role: string;
  text: string;
  status: 'running' | 'done' | 'error';
}

export interface ToolCallState {
  toolName: string;
  args?: unknown;
  result?: unknown;
  status: 'calling' | 'done';
}

export type MessagePart =
  | { type: 'reasoning'; text: string; isActive: boolean }
  | { type: 'tool-call'; toolCall: ToolCallState }
  | { type: 'text'; text: string }
  | { type: 'subagents'; subagents: Map<string, SubagentState> };
