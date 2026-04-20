import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useStreamEventHandler } from '@/client/lilka/hooks/useStreamEventHandler';

/**
 * Regression coverage for Bug 2 (chat chunk rendering): the server's
 * TextDelta/Reasoning handlers emit chunks shaped with `textDelta` (legacy),
 * while the AI SDK pass-through emits `text` (current). The handler must
 * accept both so the chat renders regardless of which code path produced
 * the chunk.
 *
 * This is a source-level tripwire — if someone narrows the fallback chain
 * back to only `event.text`, this file will fail and point them at the
 * bug that caused it.
 */
describe('useStreamEventHandler reasoning-delta shape tolerance', () => {
  it('exports the expected handler surface', () => {
    expect(typeof useStreamEventHandler).toBe('function');
  });

  it('reasoning-delta handler accepts text, textDelta and delta field names', () => {
    const source = readFileSync(join(__dirname, '../../../../../src/client/lilka/hooks/useStreamEventHandler.ts'), 'utf-8');
    // Locate the reasoning-delta case body and assert it consults every
    // known field name. Order matters: AI SDK `text` first, then the legacy
    // handler output `textDelta`, then a defensive `delta` fallback.
    const caseStart = source.indexOf("case 'reasoning-delta'");
    expect(caseStart).toBeGreaterThan(-1);
    const caseBody = source.slice(caseStart, caseStart + 800);
    expect(caseBody).toContain('e.text');
    expect(caseBody).toContain('e.textDelta');
    expect(caseBody).toContain('e.delta');
  });
});

/**
 * Regression coverage for Bug: chat tool-call/tool-result chunks render
 * empty args/result. The server's ToolHandler normalises SDK chunks from
 * `input`/`output` to `args`/`result`, but if the chunk ever reaches the
 * client with the raw SDK shape (pass-through path or future refactor),
 * the handler must still pick it up. Mirror the server-side defensive
 * coalescing (`c.args ?? c.input`, `c.result ?? c.output`).
 */
describe('useStreamEventHandler tool-call/tool-result shape tolerance', () => {
  it('tool-call handler reads both args and input field names', () => {
    const source = readFileSync(join(__dirname, '../../../../../src/client/lilka/hooks/useStreamEventHandler.ts'), 'utf-8');
    const caseStart = source.indexOf("case 'tool-call'");
    expect(caseStart).toBeGreaterThan(-1);
    const caseBody = source.slice(caseStart, caseStart + 800);
    expect(caseBody).toContain('e.args');
    expect(caseBody).toContain('e.input');
  });

  it('tool-result handler reads both result and output field names', () => {
    const source = readFileSync(join(__dirname, '../../../../../src/client/lilka/hooks/useStreamEventHandler.ts'), 'utf-8');
    const caseStart = source.indexOf("case 'tool-result'");
    expect(caseStart).toBeGreaterThan(-1);
    const caseBody = source.slice(caseStart, caseStart + 800);
    expect(caseBody).toContain('e.result');
    expect(caseBody).toContain('e.output');
  });
});
