import { createHash } from 'node:crypto';

const SENSITIVE_KEY_PATTERN = /(api[-_]?key|authorization|bearer|credential|password|secret|session|token)/i;
const SECRET_VALUE_PATTERN = /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._~+/=-]{12,})\b/g;

function fingerprint(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 12);
}

export function summarizeToolArgs(args: Record<string, unknown>): string {
  if (process.env.LILKA_LOG_SENSITIVE_TOOL_PAYLOADS === 'true') {
    return redactSecrets(JSON.stringify(redactSensitiveValues(args)));
  }

  const fields = Object.entries(args).map(([key, value]) => {
    if (SENSITIVE_KEY_PATTERN.test(key)) return `${key}:<redacted>`;
    if (typeof value === 'string') return `${key}:string(len=${value.length},sha=${fingerprint(value)})`;
    if (Array.isArray(value)) return `${key}:array(len=${value.length})`;
    if (value && typeof value === 'object') return `${key}:object(keys=${Object.keys(value as Record<string, unknown>).length})`;
    return `${key}:${typeof value}`;
  });
  return `{${fields.join(',')}}`;
}

export function summarizeCommand(command: string): string {
  const executable = command.trim().split(/\s+/)[0] || '<empty>';
  return `executable=${redactSecrets(executable)} length=${command.length} sha=${fingerprint(command)}`;
}

export function summarizeCommandWithArgs(command: string, args: string[]): string {
  return `executable=${redactSecrets(command)} args=${args.length} sha=${fingerprint([command, ...args].join('\0'))}`;
}

export function redactSecrets(value: string): string {
  return value.replace(SECRET_VALUE_PATTERN, '<redacted>');
}

function redactSensitiveValues(value: unknown, key = ''): unknown {
  if (SENSITIVE_KEY_PATTERN.test(key)) return '<redacted>';
  if (Array.isArray(value)) return value.map((item) => redactSensitiveValues(item));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([entryKey, entryValue]) => [entryKey, redactSensitiveValues(entryValue, entryKey)]),
    );
  }
  if (typeof value === 'string') return redactSecrets(value);
  return value;
}
