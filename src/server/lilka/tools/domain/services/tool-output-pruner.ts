export const DEFAULT_TOOL_OUTPUT_MAX_BYTES = 128 * 1024;
export const DEFAULT_MODEL_TOOL_OUTPUT_MAX_BYTES = 24 * 1024;

export type PrunedToolOutputEnvelope = {
  truncated: true;
  originalBytes: number;
  keptBytes: number;
  previewHead: string;
  previewTail: string;
  hint: string;
};

const TRUNCATION_HINT = 'Output was truncated to stay within the transport/journal byte budget. Narrow the query, file range, or command output.';
const HEAD_BUDGET_RATIO = 0.65;
const TAIL_BUDGET_RATIO = 0.25;

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? 'null';
  } catch {
    return JSON.stringify(String(value));
  }
}

function jsonByteLength(value: unknown): number {
  return Buffer.byteLength(safeJsonStringify(value), 'utf8');
}

function jsonInnerBytes(text: string): number {
  return Buffer.byteLength(JSON.stringify(text), 'utf8') - 2;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function safeHeadSlice(text: string, end: number): string {
  const adjusted = end > 0 && isHighSurrogate(text.charCodeAt(end - 1)) ? end - 1 : end;
  return text.slice(0, adjusted);
}

function safeTailSlice(text: string, count: number): string {
  const start = text.length - count;
  const adjusted = start < text.length && isLowSurrogate(text.charCodeAt(start)) ? start + 1 : start;
  return text.slice(adjusted);
}

function findMaxFittingCount(upperBound: number, fits: (count: number) => boolean): number {
  let low = 0;
  let high = upperBound;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(mid)) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low;
}

function sliceHeadToJsonBytes(text: string, maxInnerBytes: number): string {
  if (maxInnerBytes <= 0 || text.length === 0) return '';
  if (jsonInnerBytes(text) <= maxInnerBytes) return text;
  const count = findMaxFittingCount(text.length, (mid) => jsonInnerBytes(safeHeadSlice(text, mid)) <= maxInnerBytes);
  return safeHeadSlice(text, count);
}

function sliceTailToJsonBytes(text: string, maxInnerBytes: number): string {
  if (maxInnerBytes <= 0 || text.length === 0) return '';
  if (jsonInnerBytes(text) <= maxInnerBytes) return text;
  const count = findMaxFittingCount(text.length, (mid) => jsonInnerBytes(safeTailSlice(text, mid)) <= maxInnerBytes);
  return safeTailSlice(text, count);
}

function pruneStringOutput(text: string, originalBytes: number, maxBytes: number): string {
  const marker = `\n\n... [truncated: original ${originalBytes} bytes; ${TRUNCATION_HINT}] ...\n\n`;
  const innerBudget = Math.max(0, maxBytes - 2);
  const markerBytes = jsonInnerBytes(marker);
  if (markerBytes >= innerBudget) {
    return sliceHeadToJsonBytes(marker, innerBudget);
  }
  const contentBudget = innerBudget - markerBytes;
  const head = sliceHeadToJsonBytes(text, Math.floor(contentBudget * HEAD_BUDGET_RATIO));
  const tail = sliceTailToJsonBytes(text, Math.floor(contentBudget * TAIL_BUDGET_RATIO));
  return `${head}${marker}${tail}`;
}

function buildMinimalEnvelope(originalBytes: number, maxBytes: number): PrunedToolOutputEnvelope {
  const bareShellBytes = jsonByteLength({
    truncated: true,
    originalBytes,
    keptBytes: 0,
    previewHead: '',
    previewTail: '',
    hint: '',
  });
  const hintBudget = Math.max(0, maxBytes - bareShellBytes);
  return {
    truncated: true,
    originalBytes,
    keptBytes: 0,
    previewHead: '',
    previewTail: '',
    hint: sliceHeadToJsonBytes(TRUNCATION_HINT, hintBudget),
  };
}

function pruneStructuredOutput(serialized: string, originalBytes: number, maxBytes: number): PrunedToolOutputEnvelope {
  const shellBytes = jsonByteLength({
    truncated: true,
    originalBytes,
    keptBytes: originalBytes,
    previewHead: '',
    previewTail: '',
    hint: TRUNCATION_HINT,
  });
  if (shellBytes >= maxBytes) {
    return buildMinimalEnvelope(originalBytes, maxBytes);
  }
  const contentBudget = maxBytes - shellBytes;
  const previewHead = sliceHeadToJsonBytes(serialized, Math.floor(contentBudget * HEAD_BUDGET_RATIO));
  const previewTail = sliceTailToJsonBytes(serialized, Math.floor(contentBudget * TAIL_BUDGET_RATIO));
  const keptBytes = Buffer.byteLength(previewHead, 'utf8') + Buffer.byteLength(previewTail, 'utf8');
  return {
    truncated: true,
    originalBytes,
    keptBytes,
    previewHead,
    previewTail,
    hint: TRUNCATION_HINT,
  };
}

/**
 * Deterministically bounds oversized tool outputs to stay safely under the
 * 256 KB `JournalPartBuffer` limit while leaving normal outputs untouched.
 */
export function pruneToolOutput(output: unknown, maxBytes = DEFAULT_TOOL_OUTPUT_MAX_BYTES): unknown {
  if (output === undefined) return undefined;
  const effectiveMax = Math.max(0, Math.trunc(maxBytes));
  if (typeof output === 'string' && output.length * 6 + 2 <= effectiveMax) return output;
  const serialized = safeJsonStringify(output);
  const originalBytes = Buffer.byteLength(serialized, 'utf8');
  if (originalBytes <= effectiveMax) return output;
  if (typeof output === 'string') {
    return pruneStringOutput(output, originalBytes, effectiveMax);
  }
  return pruneStructuredOutput(serialized, originalBytes, effectiveMax);
}

function pruneErrorValue(error: unknown, maxBytes: number): unknown {
  if (error === undefined) return undefined;
  const effectiveMax = Math.max(0, Math.trunc(maxBytes));
  if (error instanceof Error) {
    const serialized = safeJsonStringify(error);
    const messageBytes = Buffer.byteLength(JSON.stringify(error.message), 'utf8');
    if (messageBytes <= effectiveMax && Buffer.byteLength(serialized, 'utf8') <= effectiveMax) return error;
    return pruneToolOutput(error.message || serialized, effectiveMax);
  }
  return pruneToolOutput(error, effectiveMax);
}

/**
 * Prunes oversized `output` payloads on `tool-result` and `code-mode-tool-result`
 * stream chunks before they enter `JournalPartBuffer`.
 */
export function pruneToolResultChunk<T extends { type: string; output?: unknown }>(chunk: T, maxBytes = DEFAULT_TOOL_OUTPUT_MAX_BYTES): T {
  if (chunk.type !== 'tool-result' && chunk.type !== 'code-mode-tool-result') return chunk;
  const pruned = pruneToolOutput(chunk.output, maxBytes);
  if (pruned === chunk.output) return chunk;
  return { ...chunk, output: pruned };
}

/**
 * Prunes oversized payloads on tool and code-mode stream chunks (`tool-result`,
 * `code-mode-tool-result`, `tool-call`, `code-mode-tool-call`, `tool-error`,
 * `code-mode-log`) before they enter `JournalTranscriptRetention` or `JournalPartBuffer`.
 */
export function pruneStreamChunk<T extends { type: string; input?: unknown; output?: unknown; error?: unknown; text?: unknown }>(
  chunk: T,
  maxBytes = DEFAULT_TOOL_OUTPUT_MAX_BYTES,
): T {
  if (chunk.type === 'tool-result' || chunk.type === 'code-mode-tool-result') {
    return pruneToolResultChunk(chunk, maxBytes);
  }
  if (chunk.type === 'tool-call' || chunk.type === 'code-mode-tool-call') {
    const pruned = pruneToolOutput(chunk.input, maxBytes);
    return pruned === chunk.input ? chunk : { ...chunk, input: pruned };
  }
  if (chunk.type === 'tool-error') {
    const pruned = pruneErrorValue(chunk.error, maxBytes);
    return pruned === chunk.error ? chunk : { ...chunk, error: pruned };
  }
  if (chunk.type === 'code-mode-log' && typeof chunk.text === 'string') {
    const pruned = pruneToolOutput(chunk.text, maxBytes);
    return pruned === chunk.text ? chunk : { ...chunk, text: pruned };
  }
  return chunk;
}
