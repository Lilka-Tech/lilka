import { createHash } from 'node:crypto';

/** Python str.strip whitespace, including separators JS trim does not remove.
 * Do not use JS trim: it also removes BOM, which Python preserves/rejects. */
export function normalizeMemPalaceName(value: string): string {
  const normalized = value.replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    /^[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/gu,
    '',
  );
  if (Array.from(normalized).length > 128 || normalized.includes('..') || !/^[\p{L}\p{N}](?:[\p{L}\p{N}_ .'-]*[\p{L}\p{N}])?$/u.test(normalized)) {
    throw new Error('Invalid MemPalace name');
  }
  return normalized;
}

/** MemPalace 3.9.0 ids.py, ID_RECIPE=v3. Lengths are Python Unicode code
 * points, not UTF-16 units or UTF-8 bytes. Do not use the stale delimiter
 * formula still mentioned in the upstream function's docstring. */
export function mempalaceDrawerId(initialWing: string, initialRoom: string, content: string): string {
  let room: string = initialRoom;

  let wing: string = initialWing;

  wing = normalizeMemPalaceName(wing);
  room = normalizeMemPalaceName(room);
  const encoded = [wing, room, content].map((part) => `${Array.from(part).length}:${part}`).join('');
  const hash = createHash('sha256').update(encoded).digest('hex').slice(0, 24);
  return `drawer_${wing}_${room}_${hash}`;
}
