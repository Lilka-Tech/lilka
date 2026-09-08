import { expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { inspectCheckpointAncestry } from '@/server/lilka/memories/domain/services/git-checkpoint-inspection';

it('finds only the selected historical body and keeps incomplete or revoked reads inconclusive', async () => {
  const objects = new Map<string, Buffer>();
  const add = (type: string, body: Buffer) => {
    const raw = Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]);
    const id = createHash('sha1').update(raw).digest('hex');
    objects.set(id, deflateSync(raw));
    return id;
  };
  const oldBlob = add('blob', Buffer.from('---\ntype: Note\n---\nold synthetic fact'));
  const newBlob = add('blob', Buffer.from('new synthetic fact'));
  const tree = (id: string) => add('tree', Buffer.concat([Buffer.from('100644 note.md\0'), Buffer.from(id, 'hex')]));
  const old = add('commit', Buffer.from(`tree ${tree(oldBlob)}\n\nold`));
  const head = add('commit', Buffer.from(`tree ${tree(newBlob)}\nparent ${old}\n\nnew`));
  let authorized = true,
    reads = 0;
  const input = {
    head,
    path: ['note.md'],
    expectedBody: 'old synthetic fact',
    authorize: async () => {
      if (!authorized) throw new Error('revoked');
    },
    readObject: async (id: string) => {
      reads++;
      const value = objects.get(id);
      if (!value) throw new Error('missing');
      return value;
    },
  };
  expect(await inspectCheckpointAncestry(input)).toMatchObject({ state: 'present', checkpoint: old, commits: 2 });
  expect(await inspectCheckpointAncestry({ ...input, path: ['other.md'] })).toMatchObject({ state: 'unknown' });
  expect(await inspectCheckpointAncestry({ ...input, expectedBody: 'not present' })).toMatchObject({ state: 'unknown' });
  reads = 0;
  expect(
    await inspectCheckpointAncestry({
      ...input,
      readObject: async (id: string) => {
        reads++;
        authorized = false;
        return objects.get(id)!;
      },
    }),
  ).toMatchObject({ state: 'unknown', objects: 1 });
  expect(reads).toBe(1);
  authorized = true;
  objects.delete(oldBlob);
  expect(await inspectCheckpointAncestry(input)).toMatchObject({ state: 'unknown' });
  authorized = false;
  reads = 0;
  expect(await inspectCheckpointAncestry(input)).toMatchObject({ state: 'unknown', objects: 0 });
  expect(reads).toBe(0);
  await expect(inspectCheckpointAncestry({ ...input, path: ['..'] })).rejects.toThrow('Invalid');
});
