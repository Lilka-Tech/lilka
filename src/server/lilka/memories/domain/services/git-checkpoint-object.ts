import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';

export type GitCheckpointObject = { type: 'blob' | 'tree' | 'commit' | 'tag'; body: Buffer };
const MAX_OBJECT_BYTES = 4 * 1024 * 1024;

export function checkpointCommitReferences(object: GitCheckpointObject): { tree: string; parents: string[] } {
  if (object.type !== 'commit' || object.body.length > MAX_OBJECT_BYTES) throw new Error('Invalid checkpoint commit');
  const end = object.body.indexOf('\n\n');
  if (end < 0 || end > 64 * 1024) throw new Error('Invalid checkpoint commit headers');
  const headers = new TextDecoder('utf-8', { fatal: true }).decode(object.body.subarray(0, end));
  let tree: string | undefined;
  const parents: string[] = [];
  for (const line of headers.split('\n')) {
    if (line.startsWith('tree ')) {
      if (tree || !/^tree [a-f0-9]{40}$/.test(line)) throw new Error('Invalid checkpoint tree reference');
      tree = line.slice(5);
    } else if (line.startsWith('parent ')) {
      if (!/^parent [a-f0-9]{40}$/.test(line) || parents.length >= 64 || parents.includes(line.slice(7)))
        throw new Error('Invalid checkpoint parent reference');
      parents.push(line.slice(7));
    }
  }
  if (!tree) throw new Error('Missing checkpoint tree reference');
  return { tree, parents };
}

/** Returns only the exact selected entry; never exposes sibling names/content.
 * Link targets are not returned as regular files and cannot be traversed. */
export function checkpointTreeEntry(object: GitCheckpointObject, selected: string): { id: string; type: 'tree' | 'blob' } | null {
  if (
    object.type !== 'tree' ||
    object.body.length > MAX_OBJECT_BYTES ||
    !selected ||
    selected.length > 1024 ||
    selected === '.' ||
    selected === '..' ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    /[\\/\x00-\x1f]/.test(selected)
  )
    throw new Error('Invalid checkpoint path component');
  const names = new Set<string>();
  let offset = 0;
  let match: { id: string; type: 'tree' | 'blob' } | null = null;
  while (offset < object.body.length) {
    if (names.size >= 8192) throw new Error('Checkpoint tree entry budget exceeded');
    const space = object.body.indexOf(32, offset),
      zero = object.body.indexOf(0, offset);
    if (space < offset || space - offset > 6 || zero <= space + 1 || zero - space > 4097 || zero + 21 > object.body.length)
      throw new Error('Invalid checkpoint tree encoding');
    const modeBytes = object.body.subarray(offset, space);
    const mode = modeBytes.toString('ascii');
    if (!['40000', '100644', '100755', '120000', '160000'].includes(mode) || !modeBytes.equals(Buffer.from(mode, 'ascii')))
      throw new Error('Unsupported checkpoint tree mode');
    const name = new TextDecoder('utf-8', { fatal: true }).decode(object.body.subarray(space + 1, zero));
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
    if (names.has(name) || name === '.' || name === '..' || /[\\/\x00-\x1f]/.test(name)) throw new Error('Ambiguous checkpoint tree name');
    names.add(name);
    if (name === selected) {
      if (mode === '120000' || mode === '160000') throw new Error('Checkpoint links cannot be followed');
      match = { id: object.body.subarray(zero + 1, zero + 21).toString('hex'), type: mode === '40000' ? 'tree' : 'blob' };
    }
    offset = zero + 21;
  }
  return match;
}

/** Pinned SHA-1 loose objects only. Packed objects, missing data and decode
 * failures require incomplete coverage, never an assertion of erasure. */
export function decodeGitCheckpointObject(id: string, compressed: Buffer, maxBytes = MAX_OBJECT_BYTES): GitCheckpointObject {
  if (
    !/^[a-f0-9]{40}$/.test(id) ||
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > MAX_OBJECT_BYTES ||
    !Buffer.isBuffer(compressed) ||
    !compressed.length ||
    compressed.length > MAX_OBJECT_BYTES
  ) {
    throw new Error('Invalid checkpoint object input');
  }
  try {
    const result = inflateSync(compressed, { maxOutputLength: maxBytes, info: true }) as unknown as {
      buffer: Buffer;
      engine: { bytesWritten: number };
    };
    // Reject trailing bytes/streams as well as truncated compression. A valid
    // prefix must not conceal other residual data in the same physical object.
    if (!Buffer.isBuffer(result.buffer) || result.engine.bytesWritten !== compressed.length) throw new Error();
    const raw = result.buffer;
    if (createHash('sha1').update(raw).digest('hex') !== id) throw new Error();
    const separator = raw.indexOf(0);
    if (separator < 0 || separator > 64) throw new Error();
    const header = /^(blob|tree|commit|tag) (0|[1-9][0-9]*)$/.exec(raw.subarray(0, separator).toString('ascii'));
    if (!header || !raw.subarray(0, separator).equals(Buffer.from(header[0], 'ascii'))) throw new Error();
    const length = Number(header[2]);
    if (!Number.isSafeInteger(length) || length !== raw.length - separator - 1) throw new Error();
    return { type: header[1] as GitCheckpointObject['type'], body: raw.subarray(separator + 1) };
  } catch {
    // Never propagate decompression content or native diagnostic payloads.
    throw new Error('Checkpoint object cannot be verified');
  }
}
