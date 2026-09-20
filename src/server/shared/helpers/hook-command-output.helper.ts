export function parseHookCommandOutput(stdout: string, limit = 12_000): string {
  const trimmed = stdout.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as { additionalContext?: unknown };
    if (typeof parsed.additionalContext === 'string') {
      return parsed.additionalContext.trim().slice(0, limit);
    }
  } catch {
    // Plain text output.
  }
  return trimmed.slice(0, limit);
}

export function mergeHookContexts(chunks: string[]): string {
  return chunks
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .join('\n\n---\n\n');
}
