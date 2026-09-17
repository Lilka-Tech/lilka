import { Injectable } from '@nestjs/common';

const FORBIDDEN_KEYS =
  /(?:authorization|cookie|token|secret|password|api[-_]?key|private[-_]?key|environment|^env$|provider[-_]?envelope|hidden[-_]?reasoning|reasoning[-_]?content|raw[-_](?:input|output|payload|response))/i;
const SECRET_VALUE =
  /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bsk-[A-Za-z0-9_-]{20,}\b|\bxox[baprs]-[A-Za-z0-9-]{10,}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b)/i;

@Injectable()
export class PortableHistorySanitizer {
  sanitize(value: unknown): unknown {
    return this.visit(value, new WeakSet<object>(), 0);
  }

  assertSafe(value: unknown): void {
    this.visit(value, new WeakSet<object>(), 0, true);
  }

  private visit(value: unknown, seen: WeakSet<object>, depth: number, reject = false): unknown {
    if (depth > 24) throw new Error('Portable history payload exceeds the maximum nesting depth');
    if (value === undefined) return null;
    if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
    if (typeof value === 'string') {
      if (!SECRET_VALUE.test(value)) return value;
      if (reject) throw new Error('Portable history payload contains secret material');
      return '[REDACTED]';
    }
    if (typeof value !== 'object') throw new Error(`Unsupported portable history value: ${typeof value}`);
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) throw new Error('Binary bodies are not portable');
    if (seen.has(value)) throw new Error('Circular portable history payload');
    seen.add(value);
    if (Array.isArray(value)) return value.map((item) => this.visit(item, seen, depth + 1, reject));
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.test(key)) {
        if (reject) throw new Error(`Unsafe portable history field: ${key}`);
        continue;
      }
      if (item !== undefined) output[key] = this.visit(item, seen, depth + 1, reject);
    }
    return output;
  }
}
