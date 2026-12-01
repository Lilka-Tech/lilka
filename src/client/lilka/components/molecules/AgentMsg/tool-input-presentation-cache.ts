import { collectPresentationSecrets } from '@/shared/helpers/presentation-redaction.helper';

// Inputs are immutable revisions from the stream reducer; WeakMap does not own payload lifetime.
const objectSecrets = new WeakMap<object, string[]>();
export function cachedToolInputSecrets(input: unknown): string[] {
  if (!input || typeof input !== 'object') return collectPresentationSecrets(input);
  const cached = objectSecrets.get(input);
  if (cached) return cached;
  const value = collectPresentationSecrets(input);
  objectSecrets.set(input, value);
  return value;
}
/** One immutable input revision per mounted tool, including the serialized-string form. */
export class ToolInputPresentationCache {
  private revisions = new Map<string, { input: unknown; secrets: string[] }>();
  read(key: string, input: unknown): string[] {
    const cached = this.revisions.get(key);
    if (cached && cached.input === input) return cached.secrets;
    const secrets = cachedToolInputSecrets(input);
    this.revisions.set(key, { input, secrets });
    return secrets;
  }
  retain(keys: ReadonlySet<string>): void {
    for (const key of this.revisions.keys()) if (!keys.has(key)) this.revisions.delete(key);
  }
}
