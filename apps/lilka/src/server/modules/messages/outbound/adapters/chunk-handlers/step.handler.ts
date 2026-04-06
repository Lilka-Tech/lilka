import type { ChunkHandler, StreamState, StreamYield } from './chunk-handler.type';

export class StepHandler implements ChunkHandler {
  *handle(chunk: any, state: StreamState): Generator<StreamYield> {
    if (chunk.type === 'finish-step') {
      const stepText = chunk.text ?? '';
      if (stepText && !state.accumulatedText) {
        const cleaned = stepText.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
        if (cleaned) {
          state.accumulatedText += cleaned;
          yield { type: 'text-delta', textDelta: cleaned } as any;
        }
      }
    }
    // start-step is a no-op (logging handled by the adapter)
  }
}
