import type { ChunkHandler, StreamChunkInput, StreamYield } from './chunk-handler.type';

interface ToolCallChunk extends StreamChunkInput {
  type: 'tool-call' | 'tool-result';
  toolName: string;
  args?: unknown;
  input?: unknown;
  result?: unknown;
  output?: unknown;
}

export class ToolHandler implements ChunkHandler {
  *handle(chunk: StreamChunkInput): Generator<StreamYield> {
    const c = chunk as ToolCallChunk;
    if (c.type === 'tool-call') {
      yield {
        type: 'tool-call',
        toolName: c.toolName,
        args: c.args ?? c.input,
      } as unknown as StreamYield;
    } else if (c.type === 'tool-result') {
      yield {
        type: 'tool-result',
        toolName: c.toolName,
        result: c.result ?? c.output,
      } as unknown as StreamYield;
    }
  }
}
