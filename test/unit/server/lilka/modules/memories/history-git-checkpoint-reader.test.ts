import { expect, it } from 'bun:test';
import { checkpointHead, checkpointObjectReader } from '@/server/lilka/memories/domain/services/git-checkpoint-reader';

it('resolves only stable loose local refs with authorization around every read', async () => {
  const id = 'a'.repeat(40);
  let calls = 0,
    auth = 0;
  const files: Record<string, string> = { '.git/HEAD': 'ref: refs/heads/main\n', '.git/refs/heads/main': `${id}\n` };
  const read = async (_root: string, path: string) => {
    calls++;
    return files[path];
  };
  const authorize = async () => {
    auth++;
  };
  expect(await checkpointHead('/store/wiki', authorize, read)).toBe(id);
  expect(calls).toBe(4);
  expect(auth).toBe(8);
  files['.git/HEAD'] = id;
  expect(await checkpointHead('/store/wiki', authorize, read)).toBe(id);
  for (const invalid of ['ref: refs/heads/../outside\n', 'ref: refs/heads//main\n', 'ref: refs/tags/main\n', 'ref: /outside\n', 'x'.repeat(1025)]) {
    files['.git/HEAD'] = invalid;
    await expect(checkpointHead('/store/wiki', authorize, read)).rejects.toThrow();
  }
  files['.git/HEAD'] = 'ref: refs/heads/main\n';
  calls = 0;
  await expect(
    checkpointHead('/store/wiki', authorize, async (...args) => {
      const value = await read(...args);
      if (calls === 2) files['.git/refs/heads/main'] = `${'b'.repeat(40)}\n`;
      return value;
    }),
  ).rejects.toThrow('changed');
  calls = 0;
  await expect(
    checkpointHead(
      '/store/wiki',
      async () => {
        throw new Error('revoked');
      },
      read,
    ),
  ).rejects.toThrow('revoked');
  expect(calls).toBe(0);
});

it('binds binary reads to the exact loose-object path and validates native transport', async () => {
  const calls: string[][] = [];
  let value: unknown = '00ff80';
  const reader = checkpointObjectReader('/authorized/wiki', async (...args) => {
    calls.push(args);
    return value;
  });
  const id = 'a'.repeat(40);
  expect(await reader(id, 3)).toEqual(Buffer.from([0, 255, 128]));
  expect(calls).toEqual([['/authorized/wiki', `.git/objects/aa/${'a'.repeat(38)}`, '3']]);
  for (const invalid of ['', '0', 'GG', 'FF', '00112233', null, ['00']]) {
    value = invalid;
    await expect(reader(id, 3)).rejects.toThrow('Invalid checkpoint binary response');
  }
  const before = calls.length;
  for (const invalid of ['../objects', 'A'.repeat(40), 'a'.repeat(64)]) await expect(reader(invalid, 3)).rejects.toThrow('Invalid checkpoint read');
  for (const limit of [0, -1, 1.5, Infinity, 4 * 1024 * 1024 + 1]) await expect(reader(id, limit)).rejects.toThrow('Invalid checkpoint read');
  expect(calls.length).toBe(before);
});
