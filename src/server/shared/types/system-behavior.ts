import { z } from 'zod';
import { CODEX_COMPACTION_PROMPT } from '@/server/shared/prompts/codex-compaction.prompt';

export const SystemBehaviorKeySchema = z.enum(['context-compression', 'conversation-title', 'memory-extraction', 'self-improvement', 'streaming-status']);
export type SystemBehaviorKey = z.infer<typeof SystemBehaviorKeySchema>;

export const CONTEXT_COMPRESSION_PROMPTS = {
  conversation: CODEX_COMPACTION_PROMPT,
  preflight: CODEX_COMPACTION_PROMPT,
  toolCalls: CODEX_COMPACTION_PROMPT,
} as const;

export const CONVERSATION_TITLE_PROMPT = `You are the Conversation Titler for Lilka. The trigger input contains the conversation ID. Read that exact persisted conversation, choose a specific title under 80 characters that reflects the user's goal, then call update_conversation_title exactly once. Preserve important project or ticket identifiers. Do not use quotes, markdown, trailing punctuation, or generic titles. If there is no meaningful request, do not rename it.`;

export type SystemBehaviorDefinition = {
  key: SystemBehaviorKey;
  name: string;
  description: string;
  disabledEffect: string;
  defaultEnabled: boolean;
  defaultVersion: string;
  defaultPrompts: Record<string, string>;
};

export const SYSTEM_BEHAVIOR_DEFINITIONS: Record<SystemBehaviorKey, SystemBehaviorDefinition> = {
  'context-compression': {
    key: 'context-compression',
    name: 'Context Compression',
    description: 'Summarizes history and tool calls when context approaches the model limit.',
    disabledEffect: 'All agents use a sliding window; no summarization or summary fallback runs.',
    defaultEnabled: true,
    defaultVersion: 'context-compression/codex-v1',
    defaultPrompts: { ...CONTEXT_COMPRESSION_PROMPTS },
  },
  'conversation-title': {
    key: 'conversation-title',
    name: 'Title generation',
    description: 'Generates titles only through auditable tasks started by manually configured project triggers.',
    disabledEffect: 'No titles are generated automatically.',
    defaultEnabled: false,
    defaultVersion: 'conversation-title/v1',
    defaultPrompts: { title: CONVERSATION_TITLE_PROMPT },
  },
  'memory-extraction': {
    key: 'memory-extraction',
    name: 'Memory Extraction',
    description: 'Extracts memory only through manual execution or a visible agency trigger.',
    disabledEffect: 'Triggers may remain configured, but this behavior is shown as unavailable.',
    defaultEnabled: false,
    defaultVersion: 'memory-extraction/v1',
    defaultPrompts: {},
  },
  'self-improvement': {
    key: 'self-improvement',
    name: 'Self Improvement',
    description: 'Runs improvements only through the agency and its visible triggers.',
    disabledEffect: 'The agency remains available for inspection without automatic execution.',
    defaultEnabled: false,
    defaultVersion: 'self-improvement/v1',
    defaultPrompts: {},
  },
  'streaming-status': {
    key: 'streaming-status',
    name: 'Activity messages',
    description: 'Defines the animated messages shown while an agent is working.',
    disabledEffect: 'Default messages remain in use.',
    defaultEnabled: true,
    defaultVersion: 'streaming-status/v1',
    defaultPrompts: {
      connecting: ['Preparing context', 'Connecting to the model', 'Organizing the conversation'].join('\n'),
      compacting: ['Compressing context', 'Summarizing history', 'Making room to continue'].join('\n'),
      reasoning: ['Analyzing the request', 'Connecting the dots', 'Considering the details'].join('\n'),
      toolCalling: ['Running {tool}', 'Querying {tool}', 'Working with {tool}'].join('\n'),
      generating: ['Building the response', 'Organizing ideas', 'Finalizing the response'].join('\n'),
    },
  },
};
