import { posix } from 'node:path';
import type { MemoryCurationWriteEntity } from '../entities/memory-curation-write.entity';
import { MemoryBackendKind } from '../memory-runtime.types';
import { mempalaceDrawerId } from './mempalace-drawer-id';

/** Provider record identity, not semantic equality of facts. Unknown operations
 * intentionally have no identity and must not be merged by guesswork. */
export function memoryRecordIdentity(write: Pick<MemoryCurationWriteEntity, 'backend' | 'scopeType' | 'scopeId' | 'operation' | 'request'>): string | null {
  if (!write.scopeId) return null;
  const args = write.request ?? {};
  let record: string;
  if (write.backend === MemoryBackendKind.OPERATIONAL && write.operation === 'memory_write_page' && typeof args.path === 'string') {
    record = posix.normalize(args.path);
  } else if (
    write.backend === MemoryBackendKind.INVESTIGATIVE &&
    write.operation === 'mempalace_add_drawer' &&
    typeof args.wing === 'string' &&
    typeof args.room === 'string' &&
    typeof args.content === 'string'
  ) {
    try {
      record = mempalaceDrawerId(args.wing, args.room, args.content);
    } catch {
      return null;
    }
  } else if (write.backend === MemoryBackendKind.INVESTIGATIVE && write.operation === 'mempalace_update_drawer' && typeof args.drawer_id === 'string') {
    record = args.drawer_id;
  } else return null;
  return JSON.stringify([write.backend, write.scopeType, write.scopeId, record]);
}
