import { describe, expect, it } from 'bun:test';
import { createStreamParser } from '@/client/utils/stream-parser';

describe('stream-parser', () => {
  it('creates a parser with chunks getter', () => {
    const parser = createStreamParser();
    expect(parser.chunks).toEqual([]);
    expect(typeof parser.addChunk).toBe('function');
  });

  it('parses SSE data lines into chunks', () => {
    const parser = createStreamParser();
    parser.addChunk('data: {"type":"text-delta","text":"hello"}\n');
    expect(parser.chunks).toHaveLength(1);
    expect(parser.chunks[0].type).toBe('text-delta');
  });

  it('ignores non-data lines', () => {
    const parser = createStreamParser();
    parser.addChunk('event: message\ndata: {"type":"text-delta","text":"ok"}\n');
    expect(parser.chunks).toHaveLength(1);
  });

  it('ignores [DONE] marker', () => {
    const parser = createStreamParser();
    parser.addChunk('data: [DONE]\n');
    expect(parser.chunks).toHaveLength(0);
  });

  it('handles malformed JSON gracefully', () => {
    const parser = createStreamParser();
    parser.addChunk('data: not-json\n');
    expect(parser.chunks).toHaveLength(0);
  });
});
