import type { ChunkHandler, StreamChunkInput, StreamYield } from './chunk-handler.type';

interface ReasoningChunk extends StreamChunkInput {
  delta?: string;
  text?: string;
}

export class ReasoningHandler implements ChunkHandler {
  *handle(chunk: StreamChunkInput): Generator<StreamYield> {
    const c = chunk as ReasoningChunk;
    if (chunk.type === 'reasoning-delta' || chunk.type === 'reasoning') {
      yield {
        type: 'reasoning-delta',
        textDelta: c.delta ?? c.text ?? '',
      } as unknown as StreamYield;
    } else {
      yield { type: chunk.type } as unknown as StreamYield;
    }
  }
}
