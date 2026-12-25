import { describe, expect, it } from 'bun:test';
import { JournalPartBuffer } from '@/server/lilka/messages/journal/application/services/journal-part-buffer';
import {
  DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES,
  DEFAULT_TOOL_OUTPUT_MAX_BYTES,
  type PrunedToolOutputEnvelope,
  pruneStreamChunk,
  pruneToolOutput,
  pruneToolResultChunk,
} from '@/server/lilka/tools/domain/services/tool-output-pruner';

describe('pruneToolOutput', () => {
  it('returns small strings, objects, arrays, and undefined untouched without mutation', () => {
    const obj = { ok: true, items: [1, 2, 3] };
    const arr = ['a', 'b', 'c'];
    const str = 'small output';

    expect(pruneToolOutput(undefined)).toBeUndefined();
    expect(pruneToolOutput(str)).toBe(str);
    expect(pruneToolOutput(obj)).toBe(obj);
    expect(pruneToolOutput(arr)).toBe(arr);
  });

  it('prunes oversized strings keeping head, tail, and truncation marker within maxBytes', () => {
    const headTag = 'START_HEAD_MARKER:';
    const tailTag = ':END_TAIL_MARKER';
    const huge = `${headTag}${'a'.repeat(80_000)}${tailTag}`;

    const pruned = pruneToolOutput(huge, 4_000);
    expect(typeof pruned).toBe('string');
    const text = pruned as string;
    expect(text.startsWith(headTag)).toBe(true);
    expect(text.endsWith(tailTag)).toBe(true);
    expect(text).toContain('truncated: original');
    expect(Buffer.byteLength(JSON.stringify(text), 'utf8')).toBeLessThanOrEqual(4_000);
  });

  it('strictly respects maxBytes for multi-byte UTF-8 and JSON-escaped characters', () => {
    const hugeUtf8 = `${'€😀"\\\n'.repeat(30_000)}`;
    const pruned = pruneToolOutput(hugeUtf8, 2_048);

    expect(typeof pruned).toBe('string');
    expect(Buffer.byteLength(JSON.stringify(pruned), 'utf8')).toBeLessThanOrEqual(2_048);
  });

  it('prunes oversized objects and arrays into a bounded structured envelope', () => {
    const hugeObject = {
      matches: Array.from({ length: 2_000 }, (_, i) => ({
        file: `src/module-${i}.ts`,
        line: i + 1,
        text: `export const value_${i} = "${'x'.repeat(40)}";`,
      })),
    };

    const pruned = pruneToolOutput(hugeObject, 6_000) as PrunedToolOutputEnvelope;
    expect(pruned.truncated).toBe(true);
    expect(pruned.originalBytes).toBeGreaterThan(6_000);
    expect(pruned.keptBytes).toBeGreaterThan(0);
    expect(pruned.previewHead.startsWith('{"matches":[')).toBe(true);
    expect(pruned.previewTail.endsWith(']}')).toBe(true);
    expect(pruned.hint.length).toBeGreaterThan(0);
    expect(Buffer.byteLength(JSON.stringify(pruned), 'utf8')).toBeLessThanOrEqual(6_000);

    const hugeArray = Array.from({ length: 3_000 }, (_, i) => `item-${i}-${'€'.repeat(10)}`);
    const prunedArray = pruneToolOutput(hugeArray, 5_000) as PrunedToolOutputEnvelope;
    expect(prunedArray.truncated).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(prunedArray), 'utf8')).toBeLessThanOrEqual(5_000);
  });

  it('uses a 128 KB default budget matching the 256 KB JournalPartBuffer limit', () => {
    expect(DEFAULT_TOOL_OUTPUT_MAX_BYTES).toBe(128 * 1024);

    const fiftyKbPayload = { text: 'a'.repeat(50_000) };
    expect(pruneToolOutput(fiftyKbPayload)).toBe(fiftyKbPayload);

    const oversizedPayload = { text: 'b'.repeat(200_000) };
    const pruned = pruneToolOutput(oversizedPayload) as PrunedToolOutputEnvelope;
    expect(pruned.truncated).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(pruned), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);
  });

  it('exports a tighter 24 KB model-facing output cap separate from the 128 KB journal cap', () => {
    expect(DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES).toBe(24 * 1024);
    expect(DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES).toBeLessThan(DEFAULT_TOOL_OUTPUT_MAX_BYTES);

    const fortyKbPayload = { output: 'm'.repeat(40_000) };
    expect(pruneToolOutput(fortyKbPayload, DEFAULT_TOOL_OUTPUT_MAX_BYTES)).toBe(fortyKbPayload);

    const modelBounded = pruneToolOutput(fortyKbPayload, DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES) as PrunedToolOutputEnvelope;
    expect(modelBounded.truncated).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(modelBounded), 'utf8')).toBeLessThanOrEqual(DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES);
  });

  it('prevents JournalPartBuffer StreamCapacityError when pruning huge tool-result chunks', async () => {
    const writes: Array<{ parts: Array<{ payload: Record<string, unknown> }> }> = [];
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async (batch: (typeof writes)[number]) => {
          writes.push(batch);
          return null;
        },
      } as never,
      'exec-1',
      'call-1',
    );

    const hugeChunk = {
      type: 'tool-result' as const,
      toolCallId: 'tool-huge-1',
      toolName: 'grep_search',
      output: '€'.repeat(120_000),
    };

    const safeChunk = pruneToolResultChunk(hugeChunk);
    expect(safeChunk).not.toBe(hugeChunk);
    expect(Buffer.byteLength(JSON.stringify(safeChunk.output), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);

    await buffer.append(safeChunk);
    await buffer.flush();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.parts).toHaveLength(1);
  });

  it('leaves non-tool-result chunks untouched', () => {
    const textChunk = { type: 'text-delta', text: 'hello' };
    expect(pruneToolResultChunk(textChunk)).toBe(textChunk);
  });
});

describe('pruneStreamChunk', () => {
  it('prunes oversized tool-call, code-mode-tool-call, code-mode-tool-result, tool-error, and code-mode-log chunks for JournalPartBuffer', async () => {
    const writes: Array<{ parts: Array<{ type: string; payload: Record<string, unknown> }> }> = [];
    const buffer = new JournalPartBuffer(
      {
        appendPartBatch: async (batch: (typeof writes)[number]) => {
          writes.push(batch);
          return null;
        },
      } as never,
      'exec-stream-chunk',
      'call-stream-chunk',
    );

    const hugeFileWriteCall = pruneStreamChunk({
      type: 'tool-call' as const,
      toolCallId: 'call-file-write',
      toolName: 'file_write',
      input: { path: 'src/generated.ts', content: 'export const line = "x";\n'.repeat(16_000) },
    });
    expect(Buffer.byteLength(JSON.stringify(hugeFileWriteCall.input), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);

    const hugeCodeModeCall = pruneStreamChunk({
      type: 'code-mode-tool-call' as const,
      parentToolCallId: 'exec-1',
      toolCallId: 'code-1',
      toolName: 'file_write',
      input: { path: 'big.txt', content: 'A'.repeat(300_000) },
    });
    expect(Buffer.byteLength(JSON.stringify(hugeCodeModeCall.input), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);

    const hugeCodeModeResult = pruneStreamChunk({
      type: 'code-mode-tool-result' as const,
      parentToolCallId: 'exec-1',
      toolCallId: 'code-1',
      toolName: 'run_shell',
      output: { stdout: 'compiler warning: line\n'.repeat(30_000), stderr: '', exitCode: 0 },
      status: 'done' as const,
    });
    expect(Buffer.byteLength(JSON.stringify(hugeCodeModeResult.output), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);

    const hugeToolError = pruneStreamChunk({
      type: 'tool-error' as const,
      toolCallId: 'call-err',
      toolName: 'execute',
      error: new Error(`fatal compiler dump:\n${'stack frame\n'.repeat(30_000)}`),
    });
    expect(Buffer.byteLength(JSON.stringify(hugeToolError.error), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);

    const hugeCodeModeLog = pruneStreamChunk({
      type: 'code-mode-log' as const,
      parentToolCallId: 'exec-1',
      level: 'log' as const,
      text: 'stdout line\n'.repeat(30_000),
    });
    expect(Buffer.byteLength(JSON.stringify(hugeCodeModeLog.text), 'utf8')).toBeLessThanOrEqual(DEFAULT_TOOL_OUTPUT_MAX_BYTES);

    for (const chunk of [hugeFileWriteCall, hugeCodeModeCall, hugeCodeModeResult, hugeToolError, hugeCodeModeLog]) {
      await buffer.append(chunk as never);
    }
    await buffer.flush();
    expect(writes.flatMap((batch) => batch.parts)).toHaveLength(5);
  });

  it('leaves small tool-call, tool-error, code-mode-log, and text-delta chunks untouched by reference', () => {
    const smallCall = { type: 'tool-call' as const, toolCallId: 'c1', toolName: 'file_write', input: { path: 'a.ts', content: 'ok' } };
    const smallErr = { type: 'tool-error' as const, toolCallId: 'c2', toolName: 'run_shell', error: new Error('exit 1') };
    const smallLog = { type: 'code-mode-log' as const, level: 'log' as const, text: 'hello' };
    const smallText = { type: 'text-delta' as const, text: 'hi' };

    expect(pruneStreamChunk(smallCall)).toBe(smallCall);
    expect(pruneStreamChunk(smallErr)).toBe(smallErr);
    expect(pruneStreamChunk(smallLog)).toBe(smallLog);
    expect(pruneStreamChunk(smallText)).toBe(smallText);
  });
});
