import { Injectable } from '@nestjs/common';
import type { TextStreamPart, ToolSet } from 'ai';
import { SUBAGENT_TOOL_NAMES } from '@/server/shared/types/message-generation.type';

@Injectable()
export class AiStreamLogRedactorService {
  formatChunk(chunk: TextStreamPart<ToolSet>): string | null {
    switch (chunk.type) {
      case 'finish':
        return `[stream:finish] usage=${JSON.stringify(chunk.totalUsage)} finishReason="${chunk.finishReason}"`;
      case 'finish-step':
        return `[stream:step-finish] finishReason="${chunk.finishReason}" usage=${JSON.stringify(chunk.usage)}`;
      case 'error':
        return `[stream:error] ${this.describeError(chunk.error)}`;
      case 'tool-call':
        if ((SUBAGENT_TOOL_NAMES as readonly string[]).includes(chunk.toolName)) return null;
        return `[stream:tool-call] id="${chunk.toolCallId}" tool="${chunk.toolName}" input=${this.describePayload(chunk.input)}`;
      case 'tool-result':
        return `[stream:tool-result] id="${chunk.toolCallId}" tool="${chunk.toolName}" output=${this.describePayload(chunk.output)}`;
      case 'tool-error':
        return `[stream:tool-error] id="${chunk.toolCallId}" tool="${chunk.toolName}" error=${this.describeError(chunk.error)}`;
      default:
        return null;
    }
  }

  describePayload(payload: unknown): string {
    if (payload == null) return JSON.stringify({ type: String(payload) });
    if (typeof payload === 'string') return JSON.stringify({ type: 'string', length: payload.length });
    if (Array.isArray(payload)) return JSON.stringify({ type: 'array', length: payload.length });
    if (typeof payload === 'object') return JSON.stringify({ type: 'object', keys: Object.keys(payload).sort() });
    return JSON.stringify({ type: typeof payload });
  }

  describeError(error: unknown): string {
    if (error instanceof Error) return JSON.stringify({ type: 'error', name: error.name });
    return this.describePayload(error);
  }
}
