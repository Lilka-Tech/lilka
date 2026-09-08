import { expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { checkpointCommitReferences, checkpointTreeEntry, decodeGitCheckpointObject } from '@/server/lilka/memories/domain/services/git-checkpoint-object';

const encode = (raw: Buffer) => ({ id: createHash('sha1').update(raw).digest('hex'), compressed: deflateSync(raw) });
it('verifies binary loose objects and rejects corrupt, oversized or ambiguous representations', () => {
  const body = Buffer.from([0, 255, 128, 13, 10]);
  const raw = Buffer.concat([Buffer.from('blob 5\0'), body]);
  const object = encode(raw);
  expect(decodeGitCheckpointObject(object.id, object.compressed)).toEqual({ type: 'blob', body });
  expect(() => decodeGitCheckpointObject('0'.repeat(40), object.compressed)).toThrow('cannot be verified');
  expect(() => decodeGitCheckpointObject(object.id, object.compressed.subarray(0, -1))).toThrow('cannot be verified');
  expect(() => decodeGitCheckpointObject(object.id, Buffer.concat([object.compressed, Buffer.from('hidden')]))).toThrow('cannot be verified');
  expect(() => decodeGitCheckpointObject(object.id, Buffer.concat([object.compressed, object.compressed]))).toThrow('cannot be verified');
  expect(() => decodeGitCheckpointObject(object.id, object.compressed, raw.length - 1)).toThrow('cannot be verified');
  for (const header of ['blob 6\0', 'blob 05\0', 'blob -1\0', 'other 5\0', 'blob 9007199254740992\0']) {
    const invalid = encode(Buffer.concat([Buffer.from(header), body]));
    expect(() => decodeGitCheckpointObject(invalid.id, invalid.compressed)).toThrow('cannot be verified');
  }
  const bomb = encode(Buffer.concat([Buffer.from('blob 100000\0'), Buffer.alloc(100000)]));
  expect(() => decodeGitCheckpointObject(bomb.id, bomb.compressed, 1024)).toThrow('cannot be verified');
  for (const limit of [0, -1, 1.5, 4 * 1024 * 1024 + 1]) {
    expect(() => decodeGitCheckpointObject(object.id, object.compressed, limit)).toThrow('Invalid');
  }
  expect(() => decodeGitCheckpointObject('../unsafe', object.compressed)).toThrow('Invalid');
  expect(() => decodeGitCheckpointObject('a'.repeat(64), object.compressed)).toThrow('Invalid');
});

it('selects exact tree entries and refuses links, duplicate names and malformed parent chains', () => {
  const id = 'a'.repeat(40),
    parent = 'b'.repeat(40);
  const commit = (headers: string) => ({ type: 'commit' as const, body: Buffer.from(`${headers}\n\nSynthetic message`) });
  expect(checkpointCommitReferences(commit(`tree ${id}\nparent ${parent}\nauthor Synthetic`))).toEqual({ tree: id, parents: [parent] });
  for (const headers of [`parent ${parent}`, `tree ${id}\ntree ${id}`, `tree invalid`, `tree ${id}\nparent ${parent}\nparent ${parent}`]) {
    expect(() => checkpointCommitReferences(commit(headers))).toThrow();
  }
  const entry = (mode: string, name: string) => Buffer.concat([Buffer.from(`${mode} ${name}\0`), Buffer.from(id, 'hex')]);
  const tree = (entries: Buffer[]) => ({ type: 'tree' as const, body: Buffer.concat(entries) });
  const normal = tree([entry('40000', 'facts'), entry('100644', 'note.md')]);
  expect(checkpointTreeEntry(normal, 'facts')).toEqual({ type: 'tree', id });
  expect(checkpointTreeEntry(normal, 'note.md')).toEqual({ type: 'blob', id });
  expect(checkpointTreeEntry(normal, 'missing')).toBeNull();
  for (const name of ['..', '.', '../facts', 'facts/child', 'facts\\child', 'bad\nname']) {
    expect(() => checkpointTreeEntry(normal, name)).toThrow();
  }
  for (const mode of ['120000', '160000', 'invalid']) {
    expect(() => checkpointTreeEntry(tree([entry(mode, 'selected')]), 'selected')).toThrow();
  }
  expect(() => checkpointTreeEntry(tree([entry('100644', 'selected'), entry('100644', 'selected')]), 'selected')).toThrow();
  expect(() => checkpointTreeEntry({ type: 'tree', body: entry('100644', 'selected').subarray(0, -1) }, 'selected')).toThrow();
});
