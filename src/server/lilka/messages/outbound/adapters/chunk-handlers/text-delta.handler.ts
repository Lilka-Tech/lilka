import { REASONING_CLOSE_TAG, REASONING_OPEN_TAG } from '@server/lilka/messages/domain/types/reasoning-tags.const';
import { TOOL_CALL_PREFIX_REGEX, UNCLOSED_THINK_REGEX } from '@server/lilka/messages/domain/types/tool-call-tags.const';
import type { ChunkHandler, StreamChunkInput, StreamState, StreamYield } from './chunk-handler.type';

interface TextDeltaChunk extends StreamChunkInput {
  delta?: string;
  text?: string;
}

function cleanTextDelta(text: string): string {
  let cleaned = text.replace(TOOL_CALL_PREFIX_REGEX, '');
  cleaned = cleaned.replace(UNCLOSED_THINK_REGEX, '');
  return cleaned;
}

export class TextDeltaHandler implements ChunkHandler {
  *handle(chunk: StreamChunkInput, state: StreamState): Generator<StreamYield> {
    const c = chunk as TextDeltaChunk;
    let text = c.delta ?? c.text ?? '';
    if (!text) return;

    text = cleanTextDelta(text);

    while (text) {
      if (state.insideThinkTag) {
        const closeIdx = text.indexOf(REASONING_CLOSE_TAG);
        if (closeIdx !== -1) {
          const reasoningText = text.slice(0, closeIdx);
          if (reasoningText) {
            yield { type: 'reasoning-delta', textDelta: reasoningText } as unknown as StreamYield;
          }
          yield { type: 'reasoning-end' } as unknown as StreamYield;
          state.insideThinkTag = false;
          text = text.slice(closeIdx + REASONING_CLOSE_TAG.length);
        } else {
          yield { type: 'reasoning-delta', textDelta: text } as unknown as StreamYield;
          text = '';
        }
      } else {
        const openIdx = text.indexOf(REASONING_OPEN_TAG);
        if (openIdx !== -1) {
          const before = text.slice(0, openIdx);
          if (before) {
            state.accumulatedText += before;
            yield { type: 'text-delta', textDelta: before } as unknown as StreamYield;
          }
          yield { type: 'reasoning-start' } as unknown as StreamYield;
          state.insideThinkTag = true;
          text = text.slice(openIdx + REASONING_OPEN_TAG.length);
        } else {
          state.accumulatedText += text;
          yield { type: 'text-delta', textDelta: text } as unknown as StreamYield;
          text = '';
        }
      }
    }
  }
}
