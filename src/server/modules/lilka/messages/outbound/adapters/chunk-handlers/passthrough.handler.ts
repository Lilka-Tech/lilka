import type { ChunkHandler, StreamYield } from './chunk-handler.type';

export class PassthroughHandler implements ChunkHandler {
  *handle(chunk: any): Generator<StreamYield> {
    yield chunk;
  }
}
