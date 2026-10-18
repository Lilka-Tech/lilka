const SENSITIVE_KEY_PATTERN =
  /^(?:api[-_]?key|access[-_]?token|refresh[-_]?token|auth(?:orization)?|bearer|client[-_]?secret|credential|cookie|password|private[-_]?key|secret|session|token)$/i;
const SECRET_ASSIGNMENT_PATTERN =
  /\b(api[-_]?key|access[-_]?token|refresh[-_]?token|authorization|client[-_]?secret|credential|cookie|password|private[-_]?key|secret|session|token)(\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}\]]+)/gi;
const SECRET_URL_PARAMETER_PATTERN =
  /([?&](?:api[-_]?key|access[-_]?token|refresh[-_]?token|auth|authorization|client[-_]?secret|credential|password|secret|session|token)=)[^&#\s]*/gi;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const PROVIDER_TOKEN_PATTERN = /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|xox[baprs]-[A-Za-z0-9-]{12,})\b/g;
const PRIVATE_KEY_PATTERN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;

const MAX_REDACTION_DEPTH = 24;
const REDACTED = '<redacted>';

export function redactProjectSnapshotText(value: string): string {
  return value
    .replace(PRIVATE_KEY_PATTERN, REDACTED)
    .replace(BEARER_PATTERN, `Bearer ${REDACTED}`)
    .replace(JWT_PATTERN, REDACTED)
    .replace(PROVIDER_TOKEN_PATTERN, REDACTED)
    .replace(SECRET_URL_PARAMETER_PATTERN, `$1${REDACTED}`)
    .replace(SECRET_ASSIGNMENT_PATTERN, (_match, key: string, separator: string) => `${key}${separator}${REDACTED}`);
}

export function redactProjectSnapshotValue(value: unknown, key = '', depth = 0): unknown {
  if (SENSITIVE_KEY_PATTERN.test(key)) return REDACTED;
  if (depth >= MAX_REDACTION_DEPTH) return REDACTED;
  if (typeof value === 'string') {
    if (key === 'baseUrl') {
      try {
        return portableProviderBaseUrl(value);
      } catch {
        /* Retain normal redaction for non-URL values. */
      }
    }
    return redactProjectSnapshotText(value);
  }
  if (Array.isArray(value)) return value.map((item) => redactProjectSnapshotValue(item, '', depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([entryKey, entryValue]) => [entryKey, redactProjectSnapshotValue(entryValue, entryKey, depth + 1)]),
    );
  }
  return value;
}

export function projectSnapshotByteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

/**
 * The harness filesystem rejects any document that carries a credential-bearing
 * key, a secret-looking string, a credential URL, or a NUL byte
 * (`HarnessSecurityService.assertSafeDocument`). Streamed tool activity and
 * trace payloads are arbitrary, so before they become part of a portable
 * package they must be sanitized on both axes:
 *
 * - values: reuse {@link redactProjectSnapshotValue} (redacts secret patterns);
 * - keys: rename any credential-bearing key so the object survives the harness
 *   safety visitor, which inspects keys (not just values).
 *
 * The renamed key preserves the original name for readability while making it
 * inert, e.g. `token` -> `token_redacted`.
 */
const HARNESS_CREDENTIAL_KEY_PATTERN = /^(?:api[_-]?key|access[_-]?token|secret|password|authorization|private[_-]?key|client[_-]?secret)$/i;
const HARNESS_SECRET_STRING_PATTERN = /(?:api[_-]?key|access[_-]?token|secret|password|authorization|bearer|private[_-]?key|client[_-]?secret)\s*(?:=|:)/i;
const HARNESS_CREDENTIAL_URL_PATTERN = /^[a-z][a-z0-9+.-]*:\/\/[^/@\s]+:[^/@\s]+@/i;
const HARNESS_KEY_REDACTION_SUFFIX = '_redacted';

function harnessSanitizeString(value: string): string {
  const redacted = redactProjectSnapshotText(value).replace(/\0/g, '');
  // Even after value redaction the string may still match the harness
  // credential heuristic (e.g. a literal `password:` label). Neutralize the
  // trigger without discarding the surrounding text.
  if (HARNESS_SECRET_STRING_PATTERN.test(redacted) || HARNESS_CREDENTIAL_URL_PATTERN.test(redacted)) return REDACTED;
  return redacted;
}

function harnessNormalizeKey(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1_$2');
}

/**
 * Produce a value that is safe to embed in the immutable harness journal:
 * secret values are redacted, credential-bearing keys are renamed, and
 * cyclic references are broken. Depth-bounded like the base redactor.
 */
export function sanitizeHarnessPortableValue(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet<object>()): unknown {
  if (depth >= MAX_REDACTION_DEPTH) return REDACTED;
  if (typeof value === 'string') return harnessSanitizeString(value);
  if (typeof value !== 'object' || value === null) return value;
  if (seen.has(value)) return REDACTED;
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeHarnessPortableValue(item, depth + 1, seen));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([entryKey, entryValue]) => {
      const safeKey = HARNESS_CREDENTIAL_KEY_PATTERN.test(harnessNormalizeKey(entryKey)) ? `${entryKey}${HARNESS_KEY_REDACTION_SUFFIX}` : entryKey;
      const safeValue = safeKey === entryKey ? sanitizeHarnessPortableValue(entryValue, depth + 1, seen) : REDACTED;
      return [safeKey, safeValue];
    }),
  );
}

/** Per-message ceiling for exported streamed activity to keep packages bounded. */
export const MAX_PORTABLE_STREAM_PARTS_BYTES = 256 * 1024;

/** Sentinel type emitted when a message's tool activity is dropped for exceeding the size cap. */
export const OMITTED_STREAM_PART_TYPE = 'tool-activity-omitted';

/**
 * Sanitize a free-text conversation field (title, target name, message
 * input/output, and string message content) so it survives the harness safety
 * visitor: secret values are redacted and credential-trigger strings
 * neutralized. Preserves `null`.
 */
export function sanitizeHarnessText<T extends string | null | undefined>(value: T): T {
  if (typeof value !== 'string') return value;
  return harnessSanitizeString(value) as T;
}

/**
 * Sanitize a message's `content`, which may be plain text or an array of
 * structured parts. Mirrors the two-axis (value + key) sanitization applied to
 * streamed activity so the harness journal accepts it.
 */
export function portableMessageContent(
  content: string | Array<{ type: string } & Record<string, unknown>>,
): string | Array<{ type: string } & Record<string, unknown>> {
  if (typeof content === 'string') return sanitizeHarnessText(content);
  if (Array.isArray(content)) return sanitizeHarnessPortableValue(content) as Array<{ type: string } & Record<string, unknown>>;
  return content;
}

/**
 * Export a message's streamed assistant activity (tool calls/results/errors) in
 * a portable, secret-safe, size-bounded form. Oversized activity is replaced by
 * a single explicit sentinel part (never partially truncated) so a recipient
 * can tell the tool transcript was intentionally omitted. Returns `undefined`
 * when there is nothing to store.
 */
export function portableStreamParts(parts: unknown): Array<{ type: string } & Record<string, unknown>> | undefined {
  if (!Array.isArray(parts) || parts.length === 0) return undefined;
  const sanitized = sanitizeHarnessPortableValue(parts) as Array<{ type?: unknown } & Record<string, unknown>>;
  const normalized = sanitized.filter((part): part is { type: string } & Record<string, unknown> => Boolean(part) && typeof part.type === 'string');
  if (normalized.length === 0) return undefined;
  if (new TextEncoder().encode(JSON.stringify(normalized)).byteLength > MAX_PORTABLE_STREAM_PARTS_BYTES)
    return [{ type: OMITTED_STREAM_PART_TYPE, reason: 'exceeded portable size cap', originalPartCount: normalized.length }];
  return normalized;
}

/** Preserve a provider endpoint while removing URL-embedded authentication. */
export function portableProviderBaseUrl(value: string): string {
  try {
    new URL(value);
  } catch {
    throw new Error('Provider endpoint URL is invalid for export');
  }
  const endpoint = value.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/?#]*@/i, '$1');
  const sensitiveParameter =
    /^(?:api[-_]?key|access[-_]?token|refresh[-_]?token|auth(?:orization)?|bearer|client[-_]?secret|credential|cookie|password|private[-_]?key|secret|session|token|sig(?:nature)?|x-amz-(?:signature|credential|security-token)|x-goog-(?:signature|credential))$/i;
  const queryStart = endpoint.indexOf('?');
  const fragmentStart = endpoint.indexOf('#');
  if (queryStart === -1 || (fragmentStart !== -1 && queryStart > fragmentStart)) return endpoint;
  const queryEnd = fragmentStart === -1 ? endpoint.length : fragmentStart;
  const query = endpoint
    .slice(queryStart + 1, queryEnd)
    .split('&')
    .map((parameter) => {
      const separator = parameter.indexOf('=');
      const name = separator === -1 ? parameter : parameter.slice(0, separator);
      let decodedName = name;
      try {
        decodedName = decodeURIComponent(name.replace(/\+/g, ' '));
      } catch {
        /* Preserve malformed non-secret parameter names. */
      }
      return sensitiveParameter.test(decodedName) ? `${name}=` : parameter;
    })
    .join('&');
  return endpoint.slice(0, queryStart + 1) + query + endpoint.slice(queryEnd);
}
