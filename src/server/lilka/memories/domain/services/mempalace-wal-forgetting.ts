/** Pinned MemPalace 3.9.0 WAL contract. The caller must stop the provider under
 * the store's exclusive maintenance lock before atomically replacing this file.
 * This only removes known per-drawer audit entries, never proves store erasure. */
export function forgetMemPalaceWalEntries(body: string, drawerIds: readonly string[]): { body: string; removed: number } {
  if (Buffer.byteLength(body) > 8 * 1024 * 1024) throw new Error('MemPalace WAL exceeds maintenance budget');
  // IDs contain normalized wing/room names, including Unicode and spaces.
  // They are exact JSON keys here, never filesystem paths or query expressions.
  if (
    !drawerIds.length ||
    drawerIds.length > 100 ||
    drawerIds.some((id) => Array.from(id).length > 512 || id.includes('..') || !/^drawer_[\p{L}\p{N}_ .'-]+$/u.test(id))
  ) {
    throw new Error('Invalid MemPalace forgetting target');
  }
  const selected = new Set(drawerIds);
  const kept: string[] = [];
  let removed = 0;
  const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
  for (const line of body.split('\n')) {
    if (!line.trim()) {
      kept.push(line);
      continue;
    }
    if (Buffer.byteLength(line) > 1024 * 1024) throw new Error('MemPalace WAL entry exceeds maintenance budget');
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      throw new Error('MemPalace WAL requires repair before forgetting');
    }
    if (!object(entry) || typeof entry.operation !== 'string' || !object(entry.params)) throw new Error('Unsupported MemPalace WAL entry');
    const id = entry.params.drawer_id;
    if (typeof id === 'string' && selected.has(id)) {
      if (!['add_drawer', 'update_drawer', 'delete_drawer'].includes(entry.operation))
        throw new Error('Unsupported MemPalace WAL operation for selected drawer');
      removed++;
    } else {
      // Unknown relationships must be reconciled, not silently dropped or kept
      // while presenting this WAL as purged of the selected identity.
      // Inspect decoded JSON too: Unicode escapes can represent a selected ID
      // without its literal bytes appearing in the stored line.
      const decoded = JSON.stringify(entry);
      if ([...selected].some((target) => line.includes(target) || decoded.includes(target))) throw new Error('Unresolved MemPalace WAL relationship');
      kept.push(line);
    }
  }
  return { body: kept.join('\n'), removed };
}
