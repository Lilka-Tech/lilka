export interface SecretRequestField {
  key: string;
  label?: string;
  description?: string;
  placeholder?: string;
  required: boolean;
  docsUrl?: string;
}

export interface SecretRequestRenderMarker {
  scope: 'project' | 'user';
  projectId?: string;
  targetPath: string;
  title?: string;
  reason?: string;
  items: SecretRequestField[];
  alreadyConfigured: string[];
  missing: string[];
  status?: 'all_configured' | 'awaiting_user';
}

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

function parseSafeDocsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Parses a tool output JSON string as a `__lilka_render: 'secret_request'` marker.
 * Accepts both `items` (canonical) and `secrets` (legacy fallback) arrays.
 */
export function parseSecretRequestRenderMarker(output: string | undefined): SecretRequestRenderMarker | null {
  if (!output) return null;
  const trimmed = output.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || parsed.__lilka_render !== 'secret_request') return null;

    const rawItems = Array.isArray(parsed.items) ? parsed.items : Array.isArray(parsed.secrets) ? parsed.secrets : null;
    if (!rawItems || rawItems.length === 0) return null;

    const seen = new Set<string>();
    const items: SecretRequestField[] = [];
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const record = raw as Record<string, unknown>;
      const key = typeof record.key === 'string' ? record.key.trim() : '';
      if (!ENV_KEY_PATTERN.test(key) || seen.has(key)) continue;
      seen.add(key);
      items.push({
        key,
        ...(typeof record.label === 'string' && record.label.trim() ? { label: record.label.trim() } : {}),
        ...(typeof record.description === 'string' && record.description.trim() ? { description: record.description.trim() } : {}),
        ...(typeof record.placeholder === 'string' && record.placeholder.trim() ? { placeholder: record.placeholder.trim() } : {}),
        required: record.required !== false,
        ...(parseSafeDocsUrl(record.docsUrl) ? { docsUrl: parseSafeDocsUrl(record.docsUrl) } : {}),
      });
    }
    if (items.length === 0) return null;

    const scope: 'project' | 'user' = parsed.scope === 'user' ? 'user' : 'project';
    const targetPath =
      typeof parsed.targetPath === 'string' && parsed.targetPath.trim() ? parsed.targetPath.trim() : scope === 'user' ? '~/.agents/.env' : '.agents/.env';
    const alreadyConfigured = Array.isArray(parsed.alreadyConfigured)
      ? parsed.alreadyConfigured.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      : [];
    const missing = Array.isArray(parsed.missing)
      ? parsed.missing.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      : items.map((item) => item.key).filter((key) => !alreadyConfigured.includes(key));

    return {
      scope,
      ...(typeof parsed.projectId === 'string' && parsed.projectId.trim() ? { projectId: parsed.projectId.trim() } : {}),
      targetPath,
      ...(typeof parsed.title === 'string' && parsed.title.trim() ? { title: parsed.title.trim() } : {}),
      ...(typeof parsed.reason === 'string' && parsed.reason.trim() ? { reason: parsed.reason.trim() } : {}),
      items,
      alreadyConfigured,
      missing,
      ...(parsed.status === 'all_configured' || parsed.status === 'awaiting_user' ? { status: parsed.status } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Extracts matching `KEY=value` assignments from a pasted `.env` snippet so users can paste
 * multiple secrets at once into the secret request card.
 */
export function parseEnvPaste(raw: string, allowedKeys: readonly string[]): Record<string, string> {
  if (!raw || allowedKeys.length === 0) return {};
  const exactAllowed = new Set(allowedKeys);
  const lowerToCanonical = new Map<string, string>();
  for (const key of allowedKeys) {
    const lower = key.toLowerCase();
    if (!lowerToCanonical.has(lower)) lowerToCanonical.set(lower, key);
  }

  const matched: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const withoutExport = trimmed.startsWith('export ') ? trimmed.slice('export '.length).trim() : trimmed;
    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex <= 0) continue;

    const rawKey = withoutExport.slice(0, eqIndex).trim();
    const canonicalKey = exactAllowed.has(rawKey) ? rawKey : lowerToCanonical.get(rawKey.toLowerCase());
    if (!canonicalKey) continue;

    let value = withoutExport.slice(eqIndex + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      try {
        const parsed = JSON.parse(value);
        value = typeof parsed === 'string' ? parsed : value.slice(1, -1);
      } catch {
        value = value.slice(1, -1);
      }
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1);
    }
    if (value.length > 0) {
      matched[canonicalKey] = value;
    }
  }
  return matched;
}

/** Formats a short path label for the header pill (e.g. `.agents/.env` or `~/.agents/.env`). */
export function compactEnvTargetLabel(targetPath: string, scope: 'project' | 'user'): string {
  const normalized = targetPath.replace(/\\/g, '/');
  if (scope === 'user' || normalized.endsWith('/.agents/.env') === false) {
    return scope === 'user' ? '~/.agents/.env' : '.agents/.env';
  }
  return '.agents/.env';
}
