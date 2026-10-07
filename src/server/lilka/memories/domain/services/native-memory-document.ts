import { MemoryRecordMetadataSchema } from '../memory-engine.types';
import {
  NATIVE_MEMORY_MAX_BODY_BYTES,
  NATIVE_MEMORY_MAX_DOCUMENT_BYTES,
  NATIVE_MEMORY_MAX_TITLE_LENGTH,
  type NativeMemoryRecord,
  nativeMemoryPath,
} from './native-memory-store.service';

const prefix = '<!-- lilka-memory-v1 ';
export function encodeNativeMemory(record: NativeMemoryRecord): string {
  return `${prefix}${JSON.stringify({ id: record.id, title: record.title, deleted: record.deleted, createdAt: record.createdAt, ...(record.metadata ? { metadata: { kind: record.metadata.kind, validity: record.metadata.validity, claims: [], ...(record.metadata.verifiedAt ? { verifiedAt: record.metadata.verifiedAt } : {}) } } : {}) }).replaceAll('--', '\\u002d\\u002d')} -->\n${record.body}`;
}
export function decodeNativeMemory(path: string, text: string) {
  nativeMemoryPath(path);
  if (Buffer.byteLength(text) > NATIVE_MEMORY_MAX_DOCUMENT_BYTES || text.includes('\0')) throw new Error('Invalid memory document');
  if (!text.startsWith(prefix)) {
    if (Buffer.byteLength(text) > NATIVE_MEMORY_MAX_BODY_BYTES) throw new Error('Oversized memory body');
    return {
      body: text,
      title: path.split('/').at(-1)?.slice(0, NATIVE_MEMORY_MAX_TITLE_LENGTH) ?? path,
      deleted: false,
      id: undefined as string | undefined,
      createdAt: undefined as string | undefined,
    };
  }
  const end = text.indexOf(' -->\n');
  if (end < 0) throw new Error('Malformed memory metadata');
  if (end > 8192) throw new Error('Oversized memory metadata');
  const metadata = JSON.parse(text.slice(prefix.length, end));
  if (
    typeof metadata.id !== 'string' ||
    metadata.id.length > 128 ||
    !/^[a-zA-Z0-9_-]+$/.test(metadata.id) ||
    typeof metadata.title !== 'string' ||
    typeof metadata.deleted !== 'boolean'
  )
    throw new Error('Invalid memory metadata');
  if (
    Buffer.byteLength(text.slice(end + 5)) > NATIVE_MEMORY_MAX_BODY_BYTES ||
    metadata.title.length > NATIVE_MEMORY_MAX_TITLE_LENGTH ||
    metadata.title.includes('\0')
  )
    throw new Error('Oversized memory body or title');
  const portableMetadata = metadata.metadata ? MemoryRecordMetadataSchema.parse(metadata.metadata) : undefined;
  if (
    portableMetadata &&
    (portableMetadata.claims.length > 0 || Object.keys(metadata.metadata).some((key) => !['kind', 'validity', 'claims', 'verifiedAt'].includes(key)))
  )
    throw new Error('Portable memory metadata cannot authorize private evidence or resource links');
  return {
    metadata: portableMetadata,
    body: text.slice(end + 5),
    title: metadata.title as string,
    deleted: metadata.deleted as boolean,
    id: metadata.id as string,
    createdAt:
      typeof metadata.createdAt === 'string' && metadata.createdAt.length <= 64 && !Number.isNaN(Date.parse(metadata.createdAt))
        ? metadata.createdAt
        : undefined,
  };
}
