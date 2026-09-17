function continuesPreviousChunk(current: string, incoming: string): boolean {
  if (!incoming) return false;
  // Preserve token boundaries when providers split on whitespace or punctuation.
  if (/^[\s.,;:!?…:)\]}"'`»\-–—]/.test(incoming)) return true;
  // Mid-word splits are rare, but safer to append than replace a long snapshot.
  return incoming.length < current.length;
}

/** Merges streamed narrative deltas, including ACP whole-message upserts. */
export function appendNarrativeText(current: string, incoming: string): string {
  if (!incoming) return current;
  if (!current) return incoming;
  if (incoming.startsWith(current)) return incoming;
  if (current.startsWith(incoming)) return current;
  if (incoming.length >= current.length && !continuesPreviousChunk(current, incoming)) return incoming;
  return `${current}${incoming}`;
}
