/** Inspect bounded error wrappers without logging SQL or parameter payloads. */
export function isSqliteFull(value: unknown): boolean {
  const pending = [{ value, depth: 0 }],
    seen = new Set<unknown>();
  for (let visited = 0; pending.length && visited < 32; visited++) {
    const next = pending.shift()!;
    if (seen.has(next.value)) continue;
    seen.add(next.value);
    if (!next.value || typeof next.value !== 'object') continue;
    const record = next.value as Record<string, unknown>;
    if (record.code === 'SQLITE_FULL' || (typeof record.message === 'string' && /^SQLITE_FULL\b/.test(record.message))) return true;
    if (next.depth < 8)
      for (const key of ['cause', 'driverError', 'originalError', 'error'])
        if (record[key] !== undefined) pending.push({ value: record[key], depth: next.depth + 1 });
  }
  return false;
}
