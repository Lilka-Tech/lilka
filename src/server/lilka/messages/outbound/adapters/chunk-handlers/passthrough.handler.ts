import type { ChunkHandler, StreamChunkInput, StreamYield } from './chunk-handler.type';

export class PassthroughHandler implements ChunkHandler {
  *handle(chunk: StreamChunkInput): Generator<StreamYield> {
    yield chunk as unknown as StreamYield;
  }
}
