import type { ChunkHandler, StreamYield } from './chunk-handler.type';

export class ToolHandler implements ChunkHandler {
  *handle(chunk: any): Generator<StreamYield> {
    if (chunk.type === 'tool-call') {
      yield { type: 'tool-call', toolName: chunk.toolName, args: chunk.args ?? chunk.input } as any;
    } else if (chunk.type === 'tool-result') {
      yield { type: 'tool-result', toolName: chunk.toolName, result: chunk.result ?? chunk.output } as any;
    }
  }
}
