import { A2UI_JSON_FENCE_OPEN, A2UI_JSONL_FENCE_OPEN, MARKDOWN_FENCE_CLOSE } from './constants';
import { type A2uiWireMessage, parseA2uiJsonLine } from './parse-wire-message';

export type A2uiStreamExtractorEvent =
  | { kind: 'markdown'; text: string }
  | { kind: 'message'; message: A2uiWireMessage; lineIndex: number }
  | { kind: 'parse-error'; error: string; rawLine?: string };

type Mode = 'markdown' | 'fence';

/**
 * Incrementally splits assistant text into markdown (outside fence) and A2UI JSONL messages (inside fence).
 */
export class A2uiStreamExtractor {
  private mode: Mode = 'markdown';
  private carry = '';
  private lineIndex = 0;

  push(delta: string): A2uiStreamExtractorEvent[] {
    if (!delta) return [];
    this.carry += delta;
    const events: A2uiStreamExtractorEvent[] = [];

    while (this.carry.length > 0) {
      if (this.mode === 'markdown') {
        const fenceAt = findEarliestFenceOpen(this.carry);
        if (fenceAt === -1) {
          const safe = withholdPartialFencePrefix(this.carry);
          if (safe) events.push({ kind: 'markdown', text: safe });
          this.carry = this.carry.slice(safe.length);
          break;
        }
        const before = this.carry.slice(0, fenceAt);
        if (before) events.push({ kind: 'markdown', text: before });
        const rest = this.carry.slice(fenceAt);
        const consumed = consumeFenceOpen(rest);
        if (!consumed) break;
        this.carry = rest.slice(consumed.length);
        this.mode = 'fence';
        continue;
      }

      const nl = this.carry.indexOf('\n');
      if (nl === -1) break;
      const line = this.carry.slice(0, nl);
      this.carry = this.carry.slice(nl + 1);
      const trimmed = line.trimEnd();
      if (trimmed.trim() === MARKDOWN_FENCE_CLOSE) {
        this.mode = 'markdown';
        continue;
      }
      const parsed = parseA2uiJsonLine(trimmed);
      this.lineIndex += 1;
      if (parsed.ok) {
        events.push({ kind: 'message', message: parsed.message, lineIndex: this.lineIndex });
      } else if (trimmed.trim()) {
        events.push({ kind: 'parse-error', error: parsed.error, rawLine: trimmed.slice(0, 500) });
      }
    }

    return events;
  }

  /** Emits trailing markdown and any complete lines still buffered in the fence. */
  flush(): A2uiStreamExtractorEvent[] {
    const events: A2uiStreamExtractorEvent[] = [];
    if (this.mode === 'markdown' && this.carry) {
      events.push({ kind: 'markdown', text: this.carry });
      this.carry = '';
    }
    return events;
  }
}

function findEarliestFenceOpen(text: string): number {
  const a = text.indexOf(A2UI_JSONL_FENCE_OPEN);
  const b = text.indexOf(A2UI_JSON_FENCE_OPEN);
  if (a === -1) return b;
  if (b === -1) return a;
  return Math.min(a, b);
}

function consumeFenceOpen(text: string): string | null {
  for (const open of [A2UI_JSONL_FENCE_OPEN, A2UI_JSON_FENCE_OPEN]) {
    if (text.startsWith(open)) {
      let rest = text.slice(open.length);
      if (rest.startsWith('\r\n')) rest = rest.slice(2);
      else if (rest.startsWith('\n')) rest = rest.slice(1);
      return text.slice(0, text.length - rest.length);
    }
  }
  return null;
}

/** Keeps a suffix that might be the start of a fence marker out of emitted markdown. */
function withholdPartialFencePrefix(text: string): string {
  const markers = [A2UI_JSONL_FENCE_OPEN, A2UI_JSON_FENCE_OPEN, '```'];
  let withhold = 0;
  for (const marker of markers) {
    for (let i = 1; i < marker.length; i += 1) {
      const prefix = marker.slice(0, i);
      if (text.endsWith(prefix)) withhold = Math.max(withhold, prefix.length);
    }
  }
  if (withhold === 0) return text;
  return text.slice(0, text.length - withhold);
}
