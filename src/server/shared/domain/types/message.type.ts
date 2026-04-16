export interface SharedMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string | unknown[];
  providerOptions?: Record<string, unknown> | undefined;
  taskId: string;
}
