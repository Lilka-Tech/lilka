const REDACTION_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // HTTP headers: Authorization, Cookie, Set-Cookie
  [/(\b(?:authorization|proxy-authorization)\s*:\s*)(?:bearer\s+|basic\s+|token\s+)?[^\r\n;,}"']+/gi, '$1[REDACTED]'],
  [/(\b(?:set-cookie|cookie)\s*:\s*)[^\r\n}"']+/gi, '$1[REDACTED]'],
  // Standalone Bearer tokens
  [/(\bbearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[REDACTED]'],
  // Cursor session cookie token
  [/(\bWorkosCursorSessionToken\s*[=:]\s*)[^\s;,}"']+/gi, '$1[REDACTED]'],
  // URL userinfo credentials
  [/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1[REDACTED]:[REDACTED]@'],
  // Query-string secret parameters
  [
    /([?&](?:api[_-]?key|apikey|token|access[_-]?token|refresh[_-]?token|id[_-]?token|secret|key|auth|password|session[_-]?token|sig|signature|x-amz-security-token)=)([^&#\s"']+)/gi,
    '$1[REDACTED]',
  ],
  // 2-part and 3-part JWTs
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]{4,})?\b/g, '[REDACTED_JWT]'],
  // Prefixed API keys and cloud credentials
  [/\bsk-[A-Za-z0-9._-]{8,}\b/g, '[REDACTED_KEY]'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]'],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_GOOGLE_KEY]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[REDACTED_GH_TOKEN]'],
  // JSON string secret fields
  [
    /("(?:api[_-]?key|apikey|token|access[_-]?token|refresh[_-]?token|id[_-]?token|secret|client[_-]?secret|password|authorization|cookie|set-cookie|session[_-]?token|private[_-]?key|credential|workoscursorsessiontoken)"\s*:\s*")([^"]*)(")/gi,
    '$1[REDACTED]$3',
  ],
  // Key-value secret pairs (e.g. api_key=..., token: ...)
  [
    /(\b(?:api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|secret|password|session[_-]?token|private[_-]?key|workoscursorsessiontoken)\s*[:=]\s*)(?:'[^']*'|"[^"]*"|[^\s,;}"']+)/gi,
    '$1[REDACTED]',
  ],
];

function rawErrorText(input: unknown): string {
  if (input instanceof Error) return input.message;
  if (typeof input === 'string') return input;
  return String(input ?? '');
}

export function sanitizeUsageErrorMessage(input: unknown, maxLength = 220): string {
  let sanitized = rawErrorText(input)
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  for (const [pattern, replacement] of REDACTION_RULES) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  return sanitized.length > maxLength ? sanitized.slice(0, maxLength) : sanitized;
}

export function sanitizeOptionalUsageError(input: string | null | undefined, maxLength = 220): string | null {
  if (!input || !input.trim()) return null;
  const cleaned = sanitizeUsageErrorMessage(input, maxLength);
  return cleaned || null;
}
