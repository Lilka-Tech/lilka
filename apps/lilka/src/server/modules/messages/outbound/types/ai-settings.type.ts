export interface GenerationSettings {
  temperature: number;
  maxTokens?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  timeout: number;
  toolChoice?: 'auto' | 'required' | 'none';
}

export type ParsedUserPrompt =
  | { type: 'text'; text: string }
  | { type: 'file'; mediaType: string; url: string };

export type MessageStreamEvent =
  | { type: 'start'; messageId: string }
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; name: string; args: unknown }
  | { type: 'thought'; delta: string }
  | { type: 'done'; fullText: string }
  | { type: 'error'; message: string };
