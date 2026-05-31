export type MempalaceSearchHit = {
  text?: string;
  wing?: string;
  room?: string;
  similarity?: number;
};

export function formatExternalMcpSearchSection(providerLabel: string, rawResult: unknown): string | null {
  const parsed = parseMempalaceSearchResult(rawResult);
  if (!parsed || parsed.length === 0) return null;

  const lines = parsed.map((hit) => {
    const location = [hit.wing, hit.room].filter(Boolean).join('/');
    const score = typeof hit.similarity === 'number' ? ` (${hit.similarity.toFixed(2)})` : '';
    const prefix = location ? `[${location}] ` : '';
    return `- ${prefix}${hit.text ?? ''}${score}`.trim();
  });

  return [`Memórias externas (${providerLabel}):`, ...lines].join('\n');
}

function parseMempalaceSearchResult(rawResult: unknown): MempalaceSearchHit[] | null {
  const payload = unwrapMcpToolPayload(rawResult);
  if (!payload || typeof payload !== 'object') return null;

  const record = payload as Record<string, unknown>;
  if (typeof record.error === 'string') return null;

  const results = record.results;
  if (!Array.isArray(results)) return null;

  return results
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      text: typeof item.text === 'string' ? item.text : undefined,
      wing: typeof item.wing === 'string' ? item.wing : undefined,
      room: typeof item.room === 'string' ? item.room : undefined,
      similarity: typeof item.similarity === 'number' ? item.similarity : undefined,
    }))
    .filter((item) => Boolean(item.text?.trim()));
}

function unwrapMcpToolPayload(rawResult: unknown): unknown {
  if (!rawResult) return null;

  if (Array.isArray(rawResult)) {
    const textChunk = rawResult.find(
      (chunk): chunk is { type?: string; text?: string } =>
        Boolean(chunk) && typeof chunk === 'object' && (chunk as { type?: string }).type === 'text',
    );
    if (textChunk?.text) {
      try {
        return JSON.parse(textChunk.text);
      } catch {
        return { results: [{ text: textChunk.text }] };
      }
    }
    return null;
  }

  if (typeof rawResult === 'string') {
    try {
      return JSON.parse(rawResult);
    } catch {
      return { results: [{ text: rawResult }] };
    }
  }

  return rawResult;
}
