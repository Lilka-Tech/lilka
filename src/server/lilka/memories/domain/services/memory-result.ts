/** Decode structured MCP results without treating returned text as instructions. */
export function memoryResultObject(result: unknown): Record<string, unknown> {
  if (Array.isArray(result)) {
    for (const part of result) {
      if (part?.type !== 'text' || typeof part.text !== 'string') continue;
      try {
        const parsed = JSON.parse(part.text);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      } catch {
        /* An unstructured result cannot prove reconciliation. */
      }
    }
    return {};
  }
  return result && typeof result === 'object' ? (result as Record<string, unknown>) : {};
}
