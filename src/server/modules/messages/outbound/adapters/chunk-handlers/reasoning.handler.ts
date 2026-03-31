import type { ChunkHandler, StreamYield } from './chunk-handler.type';

export class ReasoningHandler implements ChunkHandler {
  *handle(chunk: any): Generator<StreamYield> {
    if (chunk.type === 'reasoning-delta') {
      yield { type: 'reasoning-delta', textDelta: chunk.delta ?? chunk.text ?? '' } as any;
    } else {
      yield { type: chunk.type } as any;
    }
  }
}
