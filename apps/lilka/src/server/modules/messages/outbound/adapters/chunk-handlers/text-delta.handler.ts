import type { ChunkHandler, StreamState, StreamYield } from './chunk-handler.type';

export class TextDeltaHandler implements ChunkHandler {
  *handle(chunk: any, state: StreamState): Generator<StreamYield> {
    let text = chunk.delta ?? chunk.text ?? '';
    if (!text) return;

    while (text) {
      if (state.insideThinkTag) {
        const closeIdx = text.indexOf('</think>');
        if (closeIdx !== -1) {
          const reasoningText = text.slice(0, closeIdx);
          if (reasoningText) yield { type: 'reasoning-delta', textDelta: reasoningText } as any;
          yield { type: 'reasoning-end' } as any;
          state.insideThinkTag = false;
          text = text.slice(closeIdx + '</think>'.length);
        } else {
          yield { type: 'reasoning-delta', textDelta: text } as any;
          text = '';
        }
      } else {
        const openIdx = text.indexOf('<think>');
        if (openIdx !== -1) {
          const before = text.slice(0, openIdx);
          if (before) {
            state.accumulatedText += before;
            yield { type: 'text-delta', textDelta: before } as any;
          }
          yield { type: 'reasoning-start' } as any;
          state.insideThinkTag = true;
          text = text.slice(openIdx + '<think>'.length);
        } else {
          state.accumulatedText += text;
          yield { type: 'text-delta', textDelta: text } as any;
          text = '';
        }
      }
    }
  }
}
