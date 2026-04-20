import type { ChunkHandler, StreamChunkInput, StreamYield } from './chunk-handler.type';

function describeError(raw: unknown): string {
  if (!raw) return 'Unknown LLM stream error';
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'object') {
    const e = raw as { message?: unknown; name?: unknown; toString?: () => string };
    if (typeof e.message === 'string' && e.message.length > 0) return e.message;
    if (typeof e.name === 'string' && e.name.length > 0) return e.name;
    try {
      return JSON.stringify(raw).slice(0, 300);
    } catch {
      return String(raw);
    }
  }
  return String(raw);
}

export class ErrorChunkHandler implements ChunkHandler {
  *handle(chunk: StreamChunkInput): Generator<StreamYield> {
    yield chunk as unknown as StreamYield;
    const message = describeError((chunk as { error?: unknown }).error);
    throw new Error(`LLM stream error: ${message}`);
  }
}
