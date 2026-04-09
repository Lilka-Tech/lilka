import type { TextStreamPart, ToolSet } from 'ai';
import type { SubagentStreamEvent } from '../../types/subagent.type';

export type StreamYield = TextStreamPart<ToolSet> | SubagentStreamEvent;

export interface StreamState {
  accumulatedText: string;
  insideThinkTag: boolean;
}

export interface ChunkHandler {
  handle(
    chunk: any,
    state: StreamState,
  ): AsyncGenerator<StreamYield, void, unknown> | Generator<StreamYield, void, unknown>;
}
