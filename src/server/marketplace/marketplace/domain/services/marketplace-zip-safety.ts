import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';
import { BadRequestException } from '@nestjs/common';

const inflate = promisify(inflateRaw);
const decoder = new TextDecoder('utf-8', { fatal: true });
const decodeName = (bytes: Uint8Array): string => {
  try {
    return decoder.decode(bytes);
  } catch {
    return fail('invalid UTF-8 filename');
  }
};
const fail = (message: string): never => {
  throw new BadRequestException(`Unsafe marketplace ZIP: ${message}`);
};

function archivePath(name: string): string {
  const normalized = name.replaceAll('\\', '/');
  const path = normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
  if (
    !path ||
    normalized.startsWith('/') ||
    /^[a-z]:/i.test(normalized) ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    /[\x00-\x1f\x7f]/.test(normalized) ||
    path.split('/').some((part) => !part || part === '.' || part === '..')
  )
    fail(`invalid path ${name}`);
  return path;
}

/** Inspect raw ZIP records before JSZip can normalize or discard unsafe names. */
export async function assertMarketplaceZipSafe(
  bytes: Uint8Array,
  limits: { files: number; extractedBytes: number; fileBytes?: number; depth?: number },
): Promise<void> {
  if (bytes.byteLength > 100 * 1024 * 1024) fail('archive exceeds 100 MiB');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const range = (offset: number, size: number) => {
    if (offset < 0 || size < 0 || offset + size > bytes.byteLength) fail('truncated record');
  };
  const u16 = (offset: number) => {
    range(offset, 2);
    return view.getUint16(offset, true);
  };
  const u32 = (offset: number) => {
    range(offset, 4);
    return view.getUint32(offset, true);
  };
  const u64 = (offset: number) => {
    if (u32(offset + 4)) fail('64-bit size exceeds package limits');
    return u32(offset);
  };
  let end = -1;
  for (let at = bytes.byteLength - 22; at >= Math.max(0, bytes.byteLength - 65_557); at--) {
    if (u32(at) === 0x06054b50 && at + 22 + u16(at + 20) === bytes.byteLength) {
      end = at;
      break;
    }
  }
  if (end < 0) fail('end record missing');
  if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) fail('split archives are unsupported');
  let count = u16(end + 10),
    centralSize = u32(end + 12),
    centralOffset = u32(end + 16),
    centralEnd = end;
  const zip64 = end >= 20 && u32(end - 20) === 0x07064b50;
  if (zip64) {
    if (u32(end - 16) || u32(end - 4) !== 1) fail('split ZIP64 archives are unsupported');
    const record = u64(end - 12);
    range(record, 56);
    if (u32(record) !== 0x06064b50 || record + 12 + u64(record + 4) !== end - 20) fail('invalid ZIP64 end record');
    if (u32(record + 16) || u32(record + 20) || u64(record + 24) !== u64(record + 32)) fail('split ZIP64 archives are unsupported');
    count = u64(record + 32);
    centralSize = u64(record + 40);
    centralOffset = u64(record + 48);
    centralEnd = record;
  } else if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) fail('ZIP64 end record missing');
  if (count > limits.files) fail(`too many files (maximum ${limits.files})`);
  if (centralOffset + centralSize !== centralEnd) fail('invalid central directory range');
  const names = new Set<string>();
  const payloads: Array<{ start: number; end: number; method: number; size: number }> = [];
  let cursor = centralOffset,
    total = 0;
  const extras = (initialStart: number, length: number): { unicode?: string; zip64?: { start: number; end: number } } => {
    let start: number = initialStart;

    const stop = start + length;
    range(start, length);
    let unicode: string | undefined;
    let extended: { start: number; end: number } | undefined;
    while (start < stop) {
      if (start + 4 > stop) fail('truncated extra field');
      const kind = u16(start),
        size = u16(start + 2);
      start += 4;
      if (start + size > stop) fail('truncated extra payload');
      if (kind === 0x0001) {
        if (extended) fail('duplicate ZIP64 extra');
        extended = { start, end: start + size };
      }
      if (kind === 0x7075) {
        if (size < 5) fail('invalid Unicode path');
        unicode = decodeName(bytes.subarray(start + 5, start + size));
        archivePath(unicode);
      }
      start += size;
    }
    return { unicode, zip64: extended };
  };
  for (let index = 0; index < count; index++) {
    range(cursor, 46);
    if (u32(cursor) !== 0x02014b50) fail('invalid central entry');
    const flags = u16(cursor + 8),
      method = u16(cursor + 10);
    let compressed = u32(cursor + 20),
      size = u32(cursor + 24),
      local = u32(cursor + 42);
    const nameLength = u16(cursor + 28),
      extraLength = u16(cursor + 30),
      commentLength = u16(cursor + 32);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (next > centralEnd || u16(cursor + 34)) fail('invalid entry range');
    if (flags & 1 || ![0, 8].includes(method)) fail('unsupported encryption or compression');
    const rawName = decodeName(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    archivePath(rawName);
    const extra = extras(cursor + 46 + nameLength, extraLength);
    let extendedOffset = extra.zip64?.start ?? 0;
    const extendedValue = () => {
      if (!extra.zip64 || extendedOffset + 8 > extra.zip64.end) fail('ZIP64 entry size missing');
      const value = u64(extendedOffset);
      extendedOffset += 8;
      return value;
    };
    if (size === 0xffffffff) size = extendedValue();
    if (compressed === 0xffffffff) compressed = extendedValue();
    if (local === 0xffffffff) local = extendedValue();
    const name = archivePath(extra.unicode ?? rawName);
    if (limits.depth && name.split('/').length > limits.depth) fail('path is too deep');
    if (names.has(name)) fail(`duplicate path ${name}`);
    names.add(name);
    if (((u32(cursor + 38) >>> 16) & 0o170000) === 0o120000) fail(`symlink ${name}`);
    total += size;
    if (size > (limits.fileBytes ?? limits.extractedBytes) || total > limits.extractedBytes) fail('extracted content exceeds package limits');
    range(local, 30);
    if (u32(local) !== 0x04034b50) fail('local header missing');
    const localNameLength = u16(local + 26),
      localExtraLength = u16(local + 28);
    const localName = decodeName(bytes.subarray(local + 30, local + 30 + localNameLength));
    archivePath(localName);
    if (localName !== rawName) fail('local and central names differ');
    const localExtra = extras(local + 30 + localNameLength, localExtraLength);
    let localSize = u32(local + 22),
      localCompressed = u32(local + 18),
      localExtendedOffset = localExtra.zip64?.start ?? 0;
    const localExtended = () => {
      if (!localExtra.zip64 || localExtendedOffset + 8 > localExtra.zip64.end) fail('local ZIP64 size missing');
      const value = u64(localExtendedOffset);
      localExtendedOffset += 8;
      return value;
    };
    if (localSize === 0xffffffff) localSize = localExtended();
    if (localCompressed === 0xffffffff) localCompressed = localExtended();
    if (!(flags & 8) && (localSize !== size || localCompressed !== compressed || u32(local + 14) !== u32(cursor + 16)))
      fail('local and central sizes or CRC differ');
    if (u16(local + 8) !== method || u16(local + 6) !== flags) fail('local and central flags differ');
    const start = local + 30 + localNameLength + localExtraLength;
    if (start + compressed > centralOffset) fail('payload overlaps central directory');
    payloads.push({ start, end: start + compressed, method, size });
    cursor = next;
  }
  if (cursor !== centralEnd) fail('central directory size mismatch');
  // Bound actual inflation too: a forged uncompressed-size field must not bypass limits.
  for (const payload of payloads) {
    const compressed = bytes.subarray(payload.start, payload.end);
    const content =
      payload.method === 0
        ? compressed
        : await inflate(compressed, { maxOutputLength: limits.fileBytes ?? limits.extractedBytes }).catch(() =>
            fail('invalid or oversized compressed content'),
          );
    if (content.byteLength !== payload.size) fail('uncompressed size mismatch');
  }
}
