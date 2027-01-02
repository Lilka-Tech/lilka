import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ExtractedLocalStorageOrigin } from './browser-import.types';

const MAX_ORIGINS = 250;
const MAX_BYTES_PER_ORIGIN = 1024 * 1024;
const LEVELDB_BLOCK_SIZE = 32768;
const LEVELDB_FOOTER_SIZE = 48;
// LevelDB kTableMagicNumber = 0xdb4775248b80fb57ull (stored little-endian: lo=0x8b80fb57, hi=0xdb477524).
const LEVELDB_MAGIC_LO = 0x8b80fb57;
const LEVELDB_MAGIC_HI = 0xdb477524;

function readVarint(buf: Buffer, offset: number): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length && shift < 53) {
    const byte = buf[pos++];
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) return { value: result, next: pos };
    shift += 7;
  }
  return null;
}

export function uncompressSnappy(input: Buffer): Buffer | null {
  const lenInfo = readVarint(input, 0);
  if (!lenInfo || lenInfo.value > 16 * 1024 * 1024) return null;
  const out = Buffer.allocUnsafe(lenInfo.value);
  let src = lenInfo.next;
  let dst = 0;

  while (src < input.length) {
    const tag = input[src++];
    const type = tag & 0x03;
    if (type === 0) {
      let literalLen = (tag >>> 2) + 1;
      if (literalLen > 60) {
        const extraBytes = literalLen - 60;
        if (src + extraBytes > input.length) return null;
        literalLen = 0;
        for (let i = 0; i < extraBytes; i++) literalLen |= input[src++] << (8 * i);
        literalLen += 1;
      }
      if (src + literalLen > input.length || dst + literalLen > out.length) return null;
      input.copy(out, dst, src, src + literalLen);
      src += literalLen;
      dst += literalLen;
    } else {
      let length = 0;
      let copyOffset = 0;
      if (type === 1) {
        if (src >= input.length) return null;
        length = ((tag >>> 2) & 0x07) + 4;
        copyOffset = ((tag & 0xe0) << 3) | input[src++];
      } else if (type === 2) {
        if (src + 2 > input.length) return null;
        length = (tag >>> 2) + 1;
        copyOffset = input.readUInt16LE(src);
        src += 2;
      } else {
        if (src + 4 > input.length) return null;
        length = (tag >>> 2) + 1;
        copyOffset = input.readUInt32LE(src);
        src += 4;
      }
      if (copyOffset === 0 || copyOffset > dst || dst + length > out.length) return null;
      for (let i = 0; i < length; i++) {
        out[dst] = out[dst - copyOffset];
        dst += 1;
      }
    }
  }
  return dst === out.length ? out : null;
}

type RawKvRecord = {
  key: Buffer;
  value: Buffer;
  deleted: boolean;
  seq: number;
};

function decodeBlockEntries(block: Buffer): Array<{ key: Buffer; value: Buffer }> {
  if (block.length < 4) return [];
  const numRestarts = block.readUInt32LE(block.length - 4);
  const dataEnd = block.length - 4 - numRestarts * 4;
  if (dataEnd <= 0 || dataEnd > block.length) return [];

  const entries: Array<{ key: Buffer; value: Buffer }> = [];
  let pos = 0;
  let prevKey = Buffer.alloc(0);

  while (pos < dataEnd) {
    const shared = readVarint(block, pos);
    if (!shared) break;
    const nonShared = readVarint(block, shared.next);
    if (!nonShared) break;
    const valueLen = readVarint(block, nonShared.next);
    if (!valueLen) break;
    pos = valueLen.next;
    if (shared.value > prevKey.length || pos + nonShared.value + valueLen.value > dataEnd) break;
    const key = Buffer.concat([prevKey.subarray(0, shared.value), block.subarray(pos, pos + nonShared.value)]);
    pos += nonShared.value;
    const value = block.subarray(pos, pos + valueLen.value);
    pos += valueLen.value;
    prevKey = key;
    entries.push({ key, value });
  }
  return entries;
}

function readBlockFromTable(file: Buffer, offset: number, size: number): Buffer | null {
  if (offset < 0 || size <= 0 || offset + size + 5 > file.length) return null;
  const raw = file.subarray(offset, offset + size);
  const compressionType = file[offset + size];
  if (compressionType === 0) return raw;
  if (compressionType === 1) return uncompressSnappy(raw);
  return null;
}

function parseSstFile(file: Buffer): RawKvRecord[] {
  if (file.length < LEVELDB_FOOTER_SIZE) return [];
  const footerStart = file.length - LEVELDB_FOOTER_SIZE;
  const magicLo = file.readUInt32LE(file.length - 8);
  const magicHi = file.readUInt32LE(file.length - 4);
  if (magicLo !== LEVELDB_MAGIC_LO || magicHi !== LEVELDB_MAGIC_HI) return [];

  const metaOffset = readVarint(file, footerStart);
  if (!metaOffset) return [];
  const metaSize = readVarint(file, metaOffset.next);
  if (!metaSize) return [];
  const indexOffset = readVarint(file, metaSize.next);
  if (!indexOffset) return [];
  const indexSize = readVarint(file, indexOffset.next);
  if (!indexSize) return [];

  const indexBlock = readBlockFromTable(file, indexOffset.value, indexSize.value);
  if (!indexBlock) return [];

  const records: RawKvRecord[] = [];
  for (const indexEntry of decodeBlockEntries(indexBlock)) {
    const handleOffset = readVarint(indexEntry.value, 0);
    if (!handleOffset) continue;
    const handleSize = readVarint(indexEntry.value, handleOffset.next);
    if (!handleSize) continue;
    const dataBlock = readBlockFromTable(file, handleOffset.value, handleSize.value);
    if (!dataBlock) continue;
    for (const entry of decodeBlockEntries(dataBlock)) {
      if (entry.key.length < 8) continue;
      const userKey = entry.key.subarray(0, entry.key.length - 8);
      const trailerLo = entry.key.readUInt32LE(entry.key.length - 8);
      const trailerHi = entry.key.readUInt32LE(entry.key.length - 4);
      const kind = trailerLo & 0xff;
      const seq = (trailerLo >>> 8) + trailerHi * 2 ** 24;
      records.push({ key: userKey, value: entry.value, deleted: kind === 0, seq });
    }
  }
  return records;
}

function parseWriteBatch(batch: Buffer): RawKvRecord[] {
  if (batch.length < 12) return [];
  const seqLo = batch.readUInt32LE(0);
  const seqHi = batch.readUInt32LE(4);
  let seq = seqLo + seqHi * 2 ** 32;
  const count = batch.readUInt32LE(8);
  let pos = 12;
  const records: RawKvRecord[] = [];

  for (let i = 0; i < count && pos < batch.length; i++) {
    const tag = batch[pos++];
    const keyLen = readVarint(batch, pos);
    if (!keyLen || keyLen.next + keyLen.value > batch.length) break;
    const key = batch.subarray(keyLen.next, keyLen.next + keyLen.value);
    pos = keyLen.next + keyLen.value;
    if (tag === 1) {
      const valLen = readVarint(batch, pos);
      if (!valLen || valLen.next + valLen.value > batch.length) break;
      const value = batch.subarray(valLen.next, valLen.next + valLen.value);
      pos = valLen.next + valLen.value;
      records.push({ key, value, deleted: false, seq });
    } else if (tag === 0) {
      records.push({ key, value: Buffer.alloc(0), deleted: true, seq });
    } else {
      break;
    }
    seq += 1;
  }
  return records;
}

function parseWalLogFile(file: Buffer): RawKvRecord[] {
  const records: RawKvRecord[] = [];
  let blockStart = 0;
  let fragmentParts: Buffer[] = [];

  while (blockStart < file.length) {
    const blockEnd = Math.min(file.length, blockStart + LEVELDB_BLOCK_SIZE);
    let pos = blockStart;
    while (pos + 7 <= blockEnd) {
      const length = file.readUInt16LE(pos + 4);
      const type = file[pos + 6];
      pos += 7;
      if (type === 0 || pos + length > blockEnd) break;
      const payload = file.subarray(pos, pos + length);
      pos += length;
      if (type === 1) {
        records.push(...parseWriteBatch(payload));
      } else if (type === 2) {
        fragmentParts = [payload];
      } else if (type === 3 && fragmentParts.length > 0) {
        fragmentParts.push(payload);
      } else if (type === 4 && fragmentParts.length > 0) {
        fragmentParts.push(payload);
        records.push(...parseWriteBatch(Buffer.concat(fragmentParts)));
        fragmentParts = [];
      }
    }
    blockStart += LEVELDB_BLOCK_SIZE;
  }
  return records;
}

function decodeChromiumString(buf: Buffer): string {
  if (buf.length === 0) return '';
  const prefix = buf[0];
  const body = buf.subarray(1);
  if (prefix === 0x01) return body.toString('utf8');
  if (prefix === 0x00) return body.toString('utf16le');
  return buf.toString('utf8');
}

export function decodeChromiumLocalStorageKey(rawKey: Buffer): { origin: string; key: string } | null {
  if (rawKey.length < 4 || rawKey[0] !== 0x5f) return null; // '_'
  const sepIndex = rawKey.indexOf(0x00, 1);
  if (sepIndex <= 1 || sepIndex + 1 >= rawKey.length) return null;
  const originRaw = rawKey.subarray(1, sepIndex).toString('utf8');
  let origin: string;
  try {
    const parsed = new URL(originRaw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    origin = parsed.origin;
  } catch {
    return null;
  }
  const key = decodeChromiumString(rawKey.subarray(sepIndex + 1));
  if (!key) return null;
  return { origin, key };
}

export function readChromiumLocalStorageDirectory(
  levelDbDir: string,
  domainFilter?: (origin: string) => boolean,
): { origins: ExtractedLocalStorageOrigin[]; warnings: string[] } {
  if (!existsSync(levelDbDir)) return { origins: [], warnings: [] };
  const tempDir = mkdtempSync(join(tmpdir(), 'lilka-browser-leveldb-'));
  const warnings: string[] = [];

  try {
    const files = readdirSync(levelDbDir).filter((name) => name.endsWith('.ldb') || name.endsWith('.sst') || name.endsWith('.log'));
    const allRecords: RawKvRecord[] = [];
    let skippedFiles = 0;

    for (const fileName of files) {
      const src = join(levelDbDir, fileName);
      const dst = join(tempDir, fileName);
      try {
        copyFileSync(src, dst);
        const content = readFileSync(dst);
        const parsed = fileName.endsWith('.log') ? parseWalLogFile(content) : parseSstFile(content);
        allRecords.push(...parsed);
      } catch {
        skippedFiles += 1;
      }
    }

    if (skippedFiles > 0) {
      warnings.push(`Skipped ${skippedFiles} locked or unreadable LevelDB file(s) during best-effort LocalStorage import.`);
    }

    const latestByCompositeKey = new Map<string, { origin: string; key: string; value: string; deleted: boolean; seq: number }>();
    for (const record of allRecords) {
      const decodedKey = decodeChromiumLocalStorageKey(record.key);
      if (!decodedKey) continue;
      if (domainFilter && !domainFilter(decodedKey.origin)) continue;
      const composite = `${decodedKey.origin}\0${decodedKey.key}`;
      const existing = latestByCompositeKey.get(composite);
      if (existing && existing.seq > record.seq) continue;
      latestByCompositeKey.set(composite, {
        origin: decodedKey.origin,
        key: decodedKey.key,
        value: record.deleted ? '' : decodeChromiumString(record.value),
        deleted: record.deleted,
        seq: record.seq,
      });
    }

    const byOrigin = new Map<string, { entries: Record<string, string>; bytes: number }>();
    for (const item of latestByCompositeKey.values()) {
      if (item.deleted) continue;
      let bucket = byOrigin.get(item.origin);
      if (!bucket) {
        if (byOrigin.size >= MAX_ORIGINS) continue;
        bucket = { entries: {}, bytes: 0 };
        byOrigin.set(item.origin, bucket);
      }
      const entryBytes = Buffer.byteLength(item.key, 'utf8') + Buffer.byteLength(item.value, 'utf8');
      if (bucket.bytes + entryBytes > MAX_BYTES_PER_ORIGIN) continue;
      bucket.entries[item.key] = item.value;
      bucket.bytes += entryBytes;
    }

    const origins: ExtractedLocalStorageOrigin[] = [...byOrigin.entries()]
      .filter(([, bucket]) => Object.keys(bucket.entries).length > 0)
      .map(([origin, bucket]) => ({ origin, entries: bucket.entries }));

    return { origins, warnings };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
