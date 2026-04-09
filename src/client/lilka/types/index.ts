export interface Agency {
  id: string;
  name: string;
  description: string;
  outputPath: string;
  parentAgency?: { id: string; name: string } | null;
  childAgencies?: { id: string; name: string }[];
  triggerFolder?: string | null;
  enableDirectChat?: boolean;
  steps?: { id: string; name: string }[];
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'agency';
  content: string;
  timestamp?: Date;
}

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

export interface ChatMessageWithChunks extends ChatMessage {
  isError?: boolean;
  reasoning?: string;
  isReasoning?: boolean;
  toolCalls?: ToolCallState[];
  subagents?: Map<string, SubagentState>;
  parts?: MessagePart[];
  agentName?: string;
}
