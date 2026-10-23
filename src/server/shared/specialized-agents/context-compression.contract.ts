import { z } from 'zod';

export const CONTEXT_COMPRESSION_CONTRACT_ID = 'context-compression';
export const CONTEXT_COMPRESSION_CONTRACT_V1 = `${CONTEXT_COMPRESSION_CONTRACT_ID}/v1` as const;

/** Max summary size accepted before checkpoint (characters). */
export const CONTEXT_COMPRESSION_SUMMARY_MAX_CHARS = 120_000;

const CompressionMetaSchema = z
  .object({
    inputChars: z.number().int().min(0).optional(),
    outputChars: z.number().int().min(0).optional(),
    truncated: z.boolean().optional(),
    providerHint: z.string().max(256).optional(),
  })
  .strict();

export const ContextCompressionV1Schema = z
  .object({
    kind: z.literal('context-compression/v1'),
    summary: z.string().trim().min(1).max(CONTEXT_COMPRESSION_SUMMARY_MAX_CHARS),
    meta: CompressionMetaSchema.optional(),
  })
  .strict();

export type ContextCompressionV1 = z.infer<typeof ContextCompressionV1Schema>;

export type ContextCompressionValidationCode =
  | 'OUTPUT_EMPTY'
  | 'OUTPUT_TOO_LARGE'
  | 'OUTPUT_RATIO_EXCEEDED'
  | 'V1_MALFORMED'
  | 'V1_UNKNOWN_KIND';

export type ContextCompressionValidationResult =
  | { ok: true; summary: string; contract: 'legacy-text' | typeof CONTEXT_COMPRESSION_CONTRACT_V1; meta?: ContextCompressionV1['meta'] }
  | { ok: false; code: ContextCompressionValidationCode; message: string };

const LEGACY_RESULT_KIND = 'compression-result';

export function encodeCompressionPayload(summary: string, meta?: ContextCompressionV1['meta']): string {
  const trimmed = summary.trim();
  if (!trimmed) throw new Error('COMPRESSION_SUMMARY_EMPTY');
  return JSON.stringify({
    kind: LEGACY_RESULT_KIND,
    summary: trimmed,
    ...(meta && Object.keys(meta).length ? { meta } : {}),
  });
}

export function parseCompressionAgentOutput(raw: string): ContextCompressionValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, code: 'OUTPUT_EMPTY', message: 'Compression agent returned empty output' };

  const fromJson = tryParseJsonEnvelope(trimmed);
  if (fromJson) return fromJson;

  return validateSummaryText(trimmed, 'legacy-text');
}

function tryParseJsonEnvelope(trimmed: string): ContextCompressionValidationResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;

  if (record.kind === 'context-compression/v1') {
    const v1 = ContextCompressionV1Schema.safeParse(record);
    if (!v1.success) return { ok: false, code: 'V1_MALFORMED', message: 'Invalid context-compression/v1 envelope' };
    return validateSummaryText(v1.data.summary, CONTEXT_COMPRESSION_CONTRACT_V1, v1.data.meta);
  }

  if (record.kind === LEGACY_RESULT_KIND && typeof record.summary === 'string') {
    const meta = CompressionMetaSchema.safeParse(record.meta);
    return validateSummaryText(record.summary, 'legacy-text', meta.success ? meta.data : undefined);
  }

  if (typeof record.kind === 'string' && record.kind !== LEGACY_RESULT_KIND) {
    return { ok: false, code: 'V1_UNKNOWN_KIND', message: `Unknown compression result kind: ${record.kind}` };
  }

  return null;
}

export function validateContextCompressionSummary(
  summary: string,
  options?: { sourceTextChars?: number; maxOutputRatio?: number },
): ContextCompressionValidationResult {
  return validateSummaryText(summary, 'legacy-text', undefined, options);
}

function validateSummaryText(
  summary: string,
  contract: 'legacy-text' | typeof CONTEXT_COMPRESSION_CONTRACT_V1,
  meta?: ContextCompressionV1['meta'],
  options?: { sourceTextChars?: number; maxOutputRatio?: number },
): ContextCompressionValidationResult {
  const text = summary.trim();
  if (!text) return { ok: false, code: 'OUTPUT_EMPTY', message: 'Summary is empty' };
  if (text.length > CONTEXT_COMPRESSION_SUMMARY_MAX_CHARS) {
    return { ok: false, code: 'OUTPUT_TOO_LARGE', message: 'Summary exceeds maximum size' };
  }
  const inputChars = options?.sourceTextChars ?? meta?.inputChars;
  const maxRatio = options?.maxOutputRatio ?? 0.85;
  if (typeof inputChars === 'number' && inputChars > 0 && text.length > inputChars * maxRatio) {
    return {
      ok: false,
      code: 'OUTPUT_RATIO_EXCEEDED',
      message: 'Summary is too large relative to compressed source text',
    };
  }
  if (meta?.truncated === true && contract === CONTEXT_COMPRESSION_CONTRACT_V1) {
    return { ok: false, code: 'V1_MALFORMED', message: 'Truncated compression output cannot be applied under v1 contract' };
  }
  return { ok: true, summary: text, contract, ...(meta ? { meta } : {}) };
}

export function decodeCompressionHookPayload(value: string): { summary: string; meta?: ContextCompressionV1['meta'] } | null {
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    if (parsed.kind === LEGACY_RESULT_KIND && typeof parsed.summary === 'string' && parsed.summary.trim()) {
      const meta = CompressionMetaSchema.safeParse(parsed.meta);
      return { summary: parsed.summary.trim(), ...(meta.success ? { meta: meta.data } : {}) };
    }
    if (parsed.kind === 'context-compression/v1') {
      const v1 = ContextCompressionV1Schema.safeParse(parsed);
      if (v1.success) return { summary: v1.data.summary, ...(v1.data.meta ? { meta: v1.data.meta } : {}) };
    }
  } catch {
    return null;
  }
  return null;
}
