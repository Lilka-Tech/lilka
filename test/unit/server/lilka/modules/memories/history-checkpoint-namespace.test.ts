import { expect, it } from 'bun:test';
import { checkpointNamespace } from '@/server/lilka/memories/domain/services/checkpoint-namespace';

it('discovers only unique owner manifests with bounded authorized enumeration', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const entry = { name: id, directory: true, symbolic: false, file: false };
  let entries = [entry],
    reads = 0;
  const io = {
    list: async () => entries,
    read: async (path: string) => {
      reads++;
      return path.split('/').length === 2 ? '---\nworkspace: lilka\ntype: Scope Manifest\n---\n' : `---\nproject: ${id}\ntype: Scope Manifest\n---\n`;
    },
  };
  expect(await checkpointNamespace('/wiki', id, async () => {}, io)).toEqual({ workspaceDirectory: id, ownerDirectory: id });
  entries = [entry, entry];
  await expect(checkpointNamespace('/wiki', id, async () => {}, io)).rejects.toThrow('ambiguous');
  entries = Array(129).fill(entry);
  reads = 0;
  await expect(checkpointNamespace('/wiki', id, async () => {}, io)).rejects.toThrow('budget');
  expect(reads).toBe(0);
  entries = [{ ...entry, symbolic: true }];
  await expect(checkpointNamespace('/wiki', id, async () => {}, io)).rejects.toThrow('Unsupported');
  await expect(
    checkpointNamespace(
      '/wiki',
      id,
      async () => {
        throw new Error('revoked');
      },
      io,
    ),
  ).rejects.toThrow('revoked');
  expect(reads).toBe(0);
});
