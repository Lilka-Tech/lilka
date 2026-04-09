import type { TextStreamPart, ToolSet } from 'ai';

export type StreamChunk = TextStreamPart<ToolSet>;

export interface ParsedStream {
  chunks: StreamChunk[];
  addChunk: (rawChunk: string) => void;
}

export function createStreamParser(): ParsedStream {
  const chunks: StreamChunk[] = [];

  const addChunk = (rawChunk: string) => {
    try {
      const lines = rawChunk.split('\n').filter((line) => line.trim());
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;
        const parsed = JSON.parse(jsonStr) as StreamChunk;
        chunks.push(parsed);
      }
    } catch {
      // ignore parse errors for non-JSON chunks
    }
  };

  return {
    get chunks() {
      return chunks;
    },
    addChunk,
  };
}
