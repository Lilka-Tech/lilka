import { createHash } from 'node:crypto';
import type { UUID } from '@/server/shared/types/uuid';

const DOTAGENTS_UUID_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

function uuidToBytes(uuid: string): Uint8Array {
  const hex = uuid.replaceAll('-', '');
  const bytes = new Uint8Array(16);
  for (let index = 0; index < 16; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Derives a deterministic RFC-4122 UUIDv5 from `(scopeRoot, kind, slug)` for legacy UUID-typed
 * DTO/tRPC boundaries WITHOUT ever storing any UUID inside `.agents/` files.
 */
export function deriveDotAgentsUuid(scopeRoot: string, kind: string, slug: string): UUID {
  const nsBytes = uuidToBytes(DOTAGENTS_UUID_NAMESPACE);
  const nameBytes = Buffer.from(`${scopeRoot}\0${kind}\0${slug}`, 'utf8');
  const hash = createHash('sha1').update(nsBytes).update(nameBytes).digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x50;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}` as UUID;
}
