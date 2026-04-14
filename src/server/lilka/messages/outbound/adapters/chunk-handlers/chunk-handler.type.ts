import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '../../types/subagent.type';

export type StreamYield = TextStreamPart<ToolSet> | SubagentStreamEvent;

export interface StreamState {
  accumulatedText: string;
  insideThinkTag: boolean;
}

/**
 * Minimal structural type for any stream chunk processed by a handler.
 * Specific handlers narrow this further via dispatch on `type`.
 */
export type StreamChunkInput = { type: string } & Record<string, unknown>;

export interface ChunkHandler {
  handle(
    chunk: StreamChunkInput,
    state: StreamState,
  ): AsyncGenerator<StreamYield, void, unknown> | Generator<StreamYield, void, unknown>;
}
