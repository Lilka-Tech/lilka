const REDACTED = '[REDACTED]';
const sensitiveKey = (key: string) =>
  /^(?:authorization|cookie|setCookie|credential|credentials|awsAccessKeyId|awsSecretAccessKey)$|(?:apiKey|accessToken|refreshToken|idToken|authToken|token|password|passwd|secret|privateKey)$/i.test(
    key.replace(/[-_\s]/g, ''),
  );

/** Presentation/export only: never modifies the payload used by the agent or tool. */
export function redactPresentationText(value: string, secrets: readonly string[] = []): string {
  return secrets
    .reduce((text, secret) => text.replaceAll(secret, REDACTED), value)
    .replace(/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z ]+ )?PRIVATE KEY-----/g, REDACTED)
    .replace(/\b((?:Authorization|(?:Set-)?Cookie)\s*:\s*)[^\r\n]+/gi, `$1${REDACTED}`)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`)
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]+|(?:AKIA|ASIA)[A-Z0-9]{16})\b/g, REDACTED)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, REDACTED)
    .replace(/([?&](?:access_token|refresh_token|token|api[_-]?key|key|signature|sig|x-amz-signature|x-amz-credential)=)[^&#\s]+/gi, `$1${REDACTED}`)
    .replace(/(https?:\/\/)[^\s/@:]+:[^\s/@]+@/gi, `$1${REDACTED}@`)
    .replace(
      /\b((?:[A-Z0-9_]{1,64}_)?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret|token)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;<>]+)/gi,
      `$1${REDACTED}`,
    );
}

export function collectPresentationSecrets(value: unknown): string[] {
  const values = new Set<string>();
  const seen = new WeakSet<object>();
  const visit = (item: unknown, sensitive = false, depth = 0) => {
    if (depth > 64) return;
    if (sensitive && (typeof item === 'string' || typeof item === 'number')) {
      const text = String(item);
      if (text && text !== REDACTED) values.add(text);
      return;
    }
    if (typeof item === 'string' && /^\s*[\[{]/.test(item)) {
      try {
        visit(JSON.parse(item), sensitive, depth + 1);
      } catch {}
      return;
    }
    if (!item || typeof item !== 'object' || seen.has(item)) return;
    seen.add(item);
    for (const [key, child] of Object.entries(item)) visit(child, sensitive || sensitiveKey(key), depth + 1);
    seen.delete(item);
  };
  visit(value);
  return [...values].sort((left, right) => right.length - left.length);
}

export function redactPresentationValue(value: unknown, knownSecrets: readonly string[] = collectPresentationSecrets(value)): unknown {
  const seen = new WeakSet<object>();
  const visit = (item: unknown, depth: number): unknown => {
    if (depth > 64) return '[DEPTH LIMIT]';
    if (typeof item === 'string') {
      if (/^\s*[\[{]/.test(item)) {
        try {
          return JSON.stringify(visit(JSON.parse(item), depth + 1));
        } catch {
          /* Plain text or incomplete streamed JSON. */
        }
      }
      return redactPresentationText(item, knownSecrets);
    }
    if (item instanceof Date) return item.toISOString();
    if (!item || typeof item !== 'object') return item;
    if (seen.has(item)) return '[CIRCULAR]';
    seen.add(item);
    const result = Array.isArray(item)
      ? item.map((entry) => visit(entry, depth + 1))
      : Object.fromEntries(Object.entries(item).map(([key, entry]) => [key, sensitiveKey(key) ? REDACTED : visit(entry, depth + 1)]));
    seen.delete(item);
    return result;
  };
  return visit(value, 0);
}

export function formatProtectedToolPayload(value: string, knownSecrets?: readonly string[]): string {
  let parsed: unknown = value;
  try {
    parsed = JSON.parse(value);
  } catch {
    /* Non-JSON tool output. */
  }
  const protectedValue = redactPresentationValue(parsed, [...(knownSecrets ?? []), ...collectPresentationSecrets(parsed)]);
  return typeof protectedValue === 'string' ? protectedValue : (JSON.stringify(protectedValue, null, 2) ?? '');
}
