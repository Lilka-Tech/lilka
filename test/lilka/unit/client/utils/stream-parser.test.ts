import { describe, expect, it } from 'bun:test';
import { createStreamParser } from '@/client/lilka/utils/stream-parser';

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

  // --- Edge cases ---

  it('handles multiple data lines in a single chunk', () => {
    const parser = createStreamParser();
    parser.addChunk(
      'data: {"type":"text-delta","text":"a"}\ndata: {"type":"text-delta","text":"b"}\n',
    );
    expect(parser.chunks).toHaveLength(2);
    expect((parser.chunks[0] as any).text).toBe('a');
    expect((parser.chunks[1] as any).text).toBe('b');
  });

  it('handles empty data field', () => {
    const parser = createStreamParser();
    parser.addChunk('data: \n');
    expect(parser.chunks).toHaveLength(0);
  });

  it('ignores SSE comments (lines starting with :)', () => {
    const parser = createStreamParser();
    parser.addChunk(': keep-alive\ndata: {"type":"text-delta","text":"ok"}\n');
    expect(parser.chunks).toHaveLength(1);
    expect((parser.chunks[0] as any).text).toBe('ok');
  });

  it('handles error event type', () => {
    const parser = createStreamParser();
    parser.addChunk('data: {"type":"error","error":"timeout"}\n');
    expect(parser.chunks).toHaveLength(1);
    expect(parser.chunks[0].type).toBe('error');
  });

  it('handles reasoning events', () => {
    const parser = createStreamParser();
    parser.addChunk('data: {"type":"reasoning-start"}\n');
    parser.addChunk('data: {"type":"reasoning-delta","text":"thinking..."}\n');
    parser.addChunk('data: {"type":"reasoning-end"}\n');
    const reasoning = parser.chunks.filter((c) => c.type.startsWith('reasoning'));
    expect(reasoning).toHaveLength(3);
  });

  it('handles tool-call and tool-result events', () => {
    const parser = createStreamParser();
    parser.addChunk('data: {"type":"tool-call","toolName":"search","args":{"q":"test"}}\n');
    parser.addChunk('data: {"type":"tool-result","toolName":"search","result":"found"}\n');
    expect(parser.chunks).toHaveLength(2);
    expect(parser.chunks[0].type).toBe('tool-call');
    expect(parser.chunks[1].type).toBe('tool-result');
  });

  it('handles subagent events', () => {
    const parser = createStreamParser();
    parser.addChunk(
      'data: {"type":"subagent-start","subagentId":"s1","depth":0,"role":"helper"}\n',
    );
    parser.addChunk(
      'data: {"type":"subagent-text-delta","subagentId":"s1","depth":0,"text":"working"}\n',
    );
    parser.addChunk('data: {"type":"subagent-done","subagentId":"s1","depth":0,"result":"done"}\n');
    expect(parser.chunks).toHaveLength(3);
  });

  it('accumulates chunks across multiple addChunk calls', () => {
    const parser = createStreamParser();
    parser.addChunk('data: {"type":"text-delta","text":"first"}\n');
    parser.addChunk('data: {"type":"text-delta","text":"second"}\n');
    expect(parser.chunks).toHaveLength(2);
  });

  it('handles data lines without space after colon', () => {
    const parser = createStreamParser();
    parser.addChunk('data:{"type":"text-delta","text":"no-space"}\n');
    // Implementation checks line.startsWith('data:'), so this should parse
    expect(parser.chunks).toHaveLength(1);
    expect((parser.chunks[0] as any).text).toBe('no-space');
  });

  it('skips blank lines between events', () => {
    const parser = createStreamParser();
    parser.addChunk(
      'data: {"type":"text-delta","text":"a"}\n\n\ndata: {"type":"text-delta","text":"b"}\n',
    );
    expect(parser.chunks).toHaveLength(2);
  });
});
