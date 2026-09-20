import { SERVER_MESSAGE_CATALOG } from './server-message-catalog';

export type ServerMessageKey = (typeof SERVER_MESSAGE_CATALOG)[number]['key'];
const byKey = new Map<string, string>(SERVER_MESSAGE_CATALOG.map((entry) => [entry.key, entry.en]));
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patterns = SERVER_MESSAGE_CATALOG.map((entry) => {
  const indexes = [...entry.source.matchAll(/\{(\d+)\}/g)].map((match) => Number(match[1]));
  const pattern = new RegExp(
    `^${entry.source
      .split(/\{\d+\}/)
      .map(escapeRegex)
      .join('([\\s\\S]*?)')}$`,
    'u',
  );
  return { ...entry, indexes, pattern };
});

/** Product-owned messages only; inserted values and unknown provider diagnostics remain untouched. */
export function serverMessage(key: ServerMessageKey, values: readonly unknown[] = []): string {
  const template = byKey.get(key) ?? 'Operation failed.';
  return template.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)] ?? ''));
}

export function localizeServerError(message: string): { message: string; domainCode?: ServerMessageKey } {
  // Bound matching work; large external provider diagnostics are not translation templates.
  if (message.length > 16_384) return { message };
  for (const entry of patterns) {
    const match = entry.pattern.exec(message);
    if (!match) continue;
    const values: string[] = [];
    entry.indexes.forEach((index, offset) => {
      values[index] = match[offset + 1];
    });
    return { message: serverMessage(entry.key, values), domainCode: entry.key };
  }
  return { message };
}
