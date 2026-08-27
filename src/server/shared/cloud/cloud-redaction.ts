const SENSITIVE_FIELD = /authorization|cookie|secret|token|api[-_]?key|password|credential/i;

export function redactCloudValue(value: unknown, knownSecrets: readonly string[] = []): unknown {
  if (typeof value === 'string') return knownSecrets.filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[REDACTED]'), value);
  if (Array.isArray(value)) return value.map((item) => redactCloudValue(item, knownSecrets));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      SENSITIVE_FIELD.test(key) ? '[REDACTED]' : redactCloudValue(item, knownSecrets),
    ]),
  );
}
