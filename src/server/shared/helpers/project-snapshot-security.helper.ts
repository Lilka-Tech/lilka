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
  if (typeof value === 'string') return redactProjectSnapshotText(value);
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
