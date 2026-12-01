import { Injectable } from '@nestjs/common';

const REDACTED = '[REDACTED]';
const MAX_DEPTH = 10;
const MAX_EXACT_DEPTH = 100;
const MAX_ARRAY_ITEMS = 200;
const MAX_STRING_LENGTH = 20_000;
const MAX_PAYLOAD_BYTES = 128 * 1024;

const SENSITIVE_KEY = /(^|[_-])(api[_-]?key|authorization|cookie|credential|password|private[_-]?key|refresh[_-]?token|access[_-]?token|secret|token)($|[_-])/i;
const ENV_KEY = /(^|[_-])(env|environment)($|[_-])/i;
const BEARER_VALUE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const KEY_VALUE = /\b(sk-[A-Za-z0-9_-]{12,}|(?:api[_-]?key|token|password|secret)\s*[:=]\s*[^\s,;]+)/gi;
const JWT_VALUE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const SENSITIVE_QUERY_PARAM = /([?&](?:access_token|token|api[_-]?key|key|signature|sig|x-amz-signature|x-amz-credential)=)[^&#\s]+/gi;

@Injectable()
export class TraceRedactionService {
  sanitizeWithMetadata(value: unknown): { value: Record<string, unknown>; metadata: Record<string, unknown> } {
    const sanitized = this.sanitizeRecord(value);
    const serialized = JSON.stringify(sanitized);
    const redactionCount = (serialized.match(/\[REDACTED\]/g) ?? []).length;
    return {
      value: sanitized,
      metadata: {
        policy: 'trace-redaction-v2',
        redactionCount,
        redacted: redactionCount > 0,
        truncated: sanitized.truncated === true,
      },
    };
  }

  sanitizeRecord(value: unknown): Record<string, unknown> {
    const sanitized = this.sanitize(value, 0, new WeakSet<object>(), true);
    const record = sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized) ? (sanitized as Record<string, unknown>) : { value: sanitized };
    const serialized = JSON.stringify(record);
    if (Buffer.byteLength(serialized, 'utf8') <= MAX_PAYLOAD_BYTES) return record;
    return {
      truncated: true,
      originalBytes: Buffer.byteLength(serialized, 'utf8'),
      preview: this.redactString(serialized.slice(0, MAX_STRING_LENGTH)),
    };
  }

  /**
   * Snapshot requests need a complete redacted representation. Event payloads
   * stay bounded through sanitizeRecord(), while snapshot bodies are moved to
   * durable content-addressed storage by ExecutionTraceService.
   */
  sanitizeExactRecord(value: unknown): Record<string, unknown> {
    const sanitized = this.sanitize(value, 0, new WeakSet<object>(), false);
    return sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized) ? (sanitized as Record<string, unknown>) : { value: sanitized };
  }

  private sanitize(value: unknown, depth: number, seen: WeakSet<object>, bounded: boolean): unknown {
    if (depth > (bounded ? MAX_DEPTH : MAX_EXACT_DEPTH)) return '[MAX_DEPTH]';
    if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean') return value ?? null;
    if (typeof value === 'string') return this.redactString(value, bounded);
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'function' || typeof value === 'symbol') return `[${typeof value}]`;
    if (value instanceof Date) return value.toISOString();
    if (value instanceof Error) {
      return { name: value.name, message: this.redactString(value.message, bounded) };
    }
    if (typeof value !== 'object') return String(value);
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);

    if (Array.isArray(value)) {
      const items = bounded ? value.slice(0, MAX_ARRAY_ITEMS) : value;
      const next = items.map((item) => this.sanitize(item, depth + 1, seen, bounded));
      if (bounded && value.length > MAX_ARRAY_ITEMS) next.push(`[${value.length - MAX_ARRAY_ITEMS} ITEMS OMITTED]`);
      seen.delete(value);
      return next;
    }

    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) {
        result[key] = REDACTED;
        continue;
      }
      if (ENV_KEY.test(key) && item && typeof item === 'object') {
        result[key] = Object.fromEntries(Object.keys(item as Record<string, unknown>).map((envKey) => [envKey, REDACTED]));
        continue;
      }
      result[key] = this.sanitize(item, depth + 1, seen, bounded);
    }
    seen.delete(value);
    return result;
  }

  private redactString(value: string, bounded = true): string {
    const truncated = bounded && value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…[TRUNCATED]` : value;
    return truncated
      .replace(BEARER_VALUE, `Bearer ${REDACTED}`)
      .replace(KEY_VALUE, REDACTED)
      .replace(JWT_VALUE, REDACTED)
      .replace(SENSITIVE_QUERY_PARAM, `$1${REDACTED}`);
  }
}
