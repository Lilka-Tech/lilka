/** Merges streamed narrative deltas, including ACP whole-message upserts. */
export function appendNarrativeText(current: string, incoming: string): string {
  if (!incoming) return current;
  if (!current) return incoming;
  if (incoming.startsWith(current)) return incoming;
  if (current.startsWith(incoming)) return current;
  if (incoming.length >= current.length) return incoming;
  return `${current}${incoming}`;
}
